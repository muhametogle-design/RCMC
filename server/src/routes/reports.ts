import { Router, type Request, type Response, type NextFunction } from 'express';
import { ROLE_DEFINITIONS, getEnumLabel, type CourtLevel } from '@rcms/shared';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { getPool } from '../db/postgres.js';
import { recordAuditEvent } from '../security/audit.js';
import { getActiveGrantCaseIds, isConfidentialHidden } from '../security/guards.js';
import { canReadCaseRecord, hasRegionWideReadAccess } from '../security/courtScope.js';

export const reportsRouter = Router();

/**
 * Case ids that feed every dashboard/report aggregate. Two independent filters apply:
 *  1. Court-level read isolation — court staff only aggregate their own court, their assigned
 *     cases and explicitly authorized cases; regional oversight roles aggregate the region.
 *  2. Confidentiality — sealed cases the caller may not see are dropped and only counted in
 *     `hiddenCount` when they would otherwise have been readable.
 */
async function visibleCaseIds(req: Request): Promise<{ ids: string[]; hiddenCount: number; grants: Set<string> }> {
  const pool = getPool();
  const grants = await getActiveGrantCaseIds(req.user!.id);
  const regionWide = hasRegionWideReadAccess(req.user!);
  const res = await pool.query(
    regionWide
      ? 'SELECT id, court_id, confidentiality_level, assigned_judge_id, filed_by_id FROM cases'
      : `SELECT id, court_id, confidentiality_level, assigned_judge_id, filed_by_id FROM cases cs
         WHERE court_id = $1 OR assigned_judge_id = $2 OR EXISTS (
           SELECT 1 FROM case_confidential_access g
           WHERE g.case_id = cs.id AND g.user_id = $3 AND g.revoked_at IS NULL)`,
    regionWide ? [] : [req.user!.court_id, req.user!.id, req.user!.id]
  );
  const ids: string[] = [];
  let hiddenCount = 0;
  for (const row of res.rows) {
    if (!canReadCaseRecord(req.user!, row, grants)) continue;
    if (isConfidentialHidden(req.user!, row, grants)) hiddenCount += 1;
    else ids.push(String(row.id));
  }
  return { ids, hiddenCount, grants };
}


/* ------------------------------------------------------------------ *
 * MODULE 9 — role-specific dashboard action queues.
 * Every count is computed against `visibleIds` (confidential cases the
 * caller may not see are already excluded), so no sealed case is ever
 * disclosed through task statistics.
 * ------------------------------------------------------------------ */
interface TaskDef {
  key: string;
  label_so: string;
  label_en: string;
  count: number;
  link: string;
  severity?: 'normal' | 'attention';
}

async function buildDashboardTasks(
  user: NonNullable<Request['user']>,
  visibleIds: string[]
): Promise<TaskDef[]> {
  const pool = getPool();
  const ids = visibleIds.length ? visibleIds : ['00000000-0000-0000-0000-000000000000'];
  const count = async (sql: string, params: unknown[]): Promise<number> => {
    try {
      const r = await pool.query(sql, params);
      return Number(r.rows[0]?.c ?? 0);
    } catch {
      return 0;
    }
  };

  const awaitingReview = () =>
    count(`SELECT COUNT(*)::int AS c FROM cases WHERE status = 'registered' AND id = ANY($1::uuid[])`, [ids]);
  const returnedCases = () =>
    count(
      `SELECT COUNT(*)::int AS c FROM cases cs WHERE cs.status = 'registered' AND cs.id = ANY($1::uuid[])
         AND (SELECT r.decision FROM case_reviews r WHERE r.case_id = cs.id ORDER BY r.decided_at DESC LIMIT 1) = 'returned_for_correction'`,
      [ids]
    );
  const awaitingAssignment = () =>
    count(
      `SELECT COUNT(*)::int AS c FROM cases WHERE status IN ('active','scheduled','under_judgment')
         AND assigned_judge_id IS NULL AND id = ANY($1::uuid[])`,
      [ids]
    );
  const upcomingHearings = () =>
    count(
      `SELECT COUNT(*)::int AS c FROM hearings h JOIN cases cs ON cs.id = h.case_id
       WHERE h.status = 'scheduled' AND h.scheduled_date >= CURRENT_DATE AND cs.id = ANY($1::uuid[])`,
      [ids]
    );
  const hearingsNeedingMinutes = () =>
    count(
      `SELECT COUNT(*)::int AS c FROM hearings h JOIN cases cs ON cs.id = h.case_id
       WHERE h.status = 'scheduled' AND h.scheduled_date < CURRENT_DATE
         AND h.procedural_minutes IS NULL AND cs.id = ANY($1::uuid[])`,
      [ids]
    );
  const myCases = () =>
    count(
      `SELECT COUNT(*)::int AS c FROM cases WHERE assigned_judge_id = $2 AND id = ANY($1::uuid[])
         AND status NOT IN ('closed','archived')`,
      [ids, user.id]
    );
  const myHearings = () =>
    count(
      `SELECT COUNT(*)::int AS c FROM hearings h JOIN cases cs ON cs.id = h.case_id
       WHERE h.presiding_judge_id = $2 AND h.status = 'scheduled' AND h.scheduled_date >= CURRENT_DATE AND cs.id = ANY($1::uuid[])`,
      [ids, user.id]
    );
  const draftsPending = (mineOnly: boolean) =>
    count(
      `SELECT COUNT(*)::int AS c FROM judgments j JOIN cases cs ON cs.id = j.case_id
       WHERE j.status = 'draft_pending_signature' AND cs.id = ANY($1::uuid[])
       ${mineOnly ? 'AND (j.presiding_judge_id = $2 OR j.recorded_by_id = $2)' : ''}`,
      mineOnly ? [ids, user.id] : [ids]
    );
  const appealsOpen = () =>
    count(
      `SELECT COUNT(*)::int AS c FROM appeals a JOIN cases cs ON cs.id = a.original_case_id
       WHERE a.status IN ('filed_pending_review','admitted','under_deliberation') AND cs.id = ANY($1::uuid[])`,
      [ids]
    );
  const myAppeals = () =>
    count(
      `SELECT COUNT(*)::int AS c FROM appeals a JOIN cases cs ON cs.id = a.original_case_id
       WHERE a.assigned_judge_id = $2 AND a.status IN ('filed_pending_review','admitted','under_deliberation')
         AND cs.id = ANY($1::uuid[])`,
      [ids, user.id]
    );
  const referralsOpen = () =>
    count(
      `SELECT COUNT(*)::int AS c FROM supreme_court_referrals r
       WHERE r.original_case_id = ANY($1::uuid[]) AND r.external_status IN ('prepared','submitted_external','acknowledged_by_registry')`,
      [ids]
    );
  const closedNotArchived = () =>
    count(
      `SELECT COUNT(*)::int AS c FROM cases cs
       WHERE cs.status = 'closed' AND cs.id = ANY($1::uuid[])
         AND NOT EXISTS (SELECT 1 FROM digital_archives a WHERE a.original_case_id = cs.id)`,
      [ids]
    );
  const pendingScans = () =>
    hasRegionWideReadAccess(user)
      ? count(`SELECT COUNT(*)::int AS c FROM digital_archives WHERE digitization_status = 'pending_scan'`, [])
      : count(`SELECT COUNT(*)::int AS c FROM digital_archives WHERE digitization_status = 'pending_scan' AND court_id = $1`, [user.court_id]);
  const suspendedUsers = () => count(`SELECT COUNT(*)::int AS c FROM users WHERE status = 'suspended'`, []);

  const tasks: TaskDef[] = [];
  switch (user.role) {
    case 'court_clerk': {
      tasks.push(
        { key: 'casesAwaitingReview', label_so: 'Kiisaska sugaya dib-u-eegis', label_en: 'Cases awaiting registrar review', count: await awaitingReview(), link: '/review' },
        { key: 'returnedCases', label_so: 'Kiisaska la celiyay sixitaan', label_en: 'Cases returned for correction', count: await returnedCases(), link: '/review', severity: 'attention' },
        { key: 'upcomingHearings', label_so: 'Dhageysiyada soo socda', label_en: 'Upcoming hearings', count: await upcomingHearings(), link: '/hearings' },
        { key: 'hearingsNeedingMinutes', label_so: 'Dhageysiyo qoraal u baahan', label_en: 'Past hearings needing minutes', count: await hearingsNeedingMinutes(), link: '/hearings', severity: 'attention' }
      );
      break;
    }
    case 'court_admin': {
      tasks.push(
        { key: 'awaitingAssignment', label_so: 'Kiisaska sugaya xilsaaris', label_en: 'Cases awaiting judge assignment', count: await awaitingAssignment(), link: '/assignments' },
        { key: 'upcomingHearings', label_so: 'Dhageysiyada soo socda', label_en: 'Upcoming hearings', count: await upcomingHearings(), link: '/hearings' },
        { key: 'hearingsNeedingMinutes', label_so: 'Dhageysiyo qoraal u baahan', label_en: 'Past hearings needing minutes', count: await hearingsNeedingMinutes(), link: '/hearings', severity: 'attention' },
        { key: 'casesAwaitingReview', label_so: 'Kiisaska sugaya dib-u-eegis', label_en: 'Cases awaiting registrar review', count: await awaitingReview(), link: '/review' }
      );
      break;
    }
    case 'judge': {
      tasks.push(
        { key: 'myAssignedCases', label_so: 'Kiisaska lay xilsaaray', label_en: 'Cases assigned to me', count: await myCases(), link: '/cases' },
        { key: 'myHearings', label_so: 'Dhageysiyadayda soo socda', label_en: 'My upcoming hearings', count: await myHearings(), link: '/hearings' },
        { key: 'draftsPendingApproval', label_so: 'Qabyooyin sugaya ansixin', label_en: 'Draft judgments awaiting approval', count: await draftsPending(true), link: '/judgments', severity: 'attention' },
        { key: 'myAppeals', label_so: 'Racfaanno lay xilsaaray', label_en: 'Appeals assigned to me', count: await myAppeals(), link: '/appeals' }
      );
      break;
    }
    case 'chief_justice': {
      tasks.push(
        { key: 'draftsPendingApproval', label_so: 'Qabyooyin sugaya ansixin', label_en: 'Draft judgments awaiting approval', count: await draftsPending(false), link: '/judgments', severity: 'attention' },
        { key: 'appealsOpen', label_so: 'Racfaanno la tixgelinayo', label_en: 'Appeals under deliberation', count: await appealsOpen(), link: '/appeals' },
        { key: 'referralsPrepared', label_so: 'Gudbinno Maxkamadda Sare', label_en: 'Supreme Court referrals open', count: await referralsOpen(), link: '/appeals' },
        { key: 'casesAwaitingReview', label_so: 'Kiisaska sugaya dib-u-eegis', label_en: 'Cases awaiting registrar review', count: await awaitingReview(), link: '/review' }
      );
      break;
    }
    case 'records_officer': {
      tasks.push(
        { key: 'closedNotArchived', label_so: 'Kiisas xiran oo aan kaydsanayn', label_en: 'Closed cases not yet archived', count: await closedNotArchived(), link: '/archives', severity: 'attention' },
        { key: 'pendingScans', label_so: 'Kayd u baahan iskaan', label_en: 'Archives pending digitization', count: await pendingScans(), link: '/archives' },
        { key: 'upcomingHearings', label_so: 'Dhageysiyada soo socda', label_en: 'Upcoming hearings', count: await upcomingHearings(), link: '/hearings' }
      );
      break;
    }
    default: {
      tasks.push(
        { key: 'suspendedUsers', label_so: 'Akoonno la joojiyay', label_en: 'Suspended accounts', count: await suspendedUsers(), link: '/users' },
        { key: 'awaitingAssignment', label_so: 'Kiisaska sugaya xilsaaris', label_en: 'Cases awaiting judge assignment', count: await awaitingAssignment(), link: '/assignments' },
        { key: 'auditChain', label_so: 'Hubi silsiladda diiwaanka', label_en: 'Verify the audit chain', count: 1, link: '/audit-logs' }
      );
    }
  }
  return tasks.filter((task) => task.count > 0);
}

reportsRouter.get('/dashboard', requireAuth, requirePermission('dashboard:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const { ids, hiddenCount } = await visibleCaseIds(req);
    const idList = ids.length ? ids : ['00000000-0000-0000-0000-000000000000'];

    const counts = await pool.query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE status IN ('active','registered','scheduled','under_judgment'))::int AS active,
         COUNT(*) FILTER (WHERE status IN ('closed','archived'))::int AS closed
       FROM cases WHERE id = ANY($1::uuid[])`,
      [idList]
    );
    const upcoming = await pool.query(
      `SELECT COUNT(*)::int AS c FROM hearings h JOIN cases cs ON cs.id = h.case_id
       WHERE h.status = 'scheduled' AND h.scheduled_date >= CURRENT_DATE AND cs.id = ANY($1::uuid[])`,
      [idList]
    );
    const recentJudgmentsCount = await pool.query(
      `SELECT COUNT(*)::int AS c FROM judgments j JOIN cases cs ON cs.id = j.case_id
       WHERE cs.id = ANY($1::uuid[]) AND j.created_at >= NOW() - INTERVAL '90 days'`,
      [idList]
    );
    const pendingAppealsCount = await pool.query(
      `SELECT COUNT(*)::int AS c FROM appeals a JOIN cases cs ON cs.id = a.original_case_id
       WHERE cs.id = ANY($1::uuid[]) AND a.status IN ('filed_pending_review','admitted','under_deliberation')`,
      [idList]
    );
    let referralCount = 0;
    try {
      const rr = await pool.query(
        `SELECT COUNT(*)::int AS c FROM supreme_court_referrals r
         WHERE r.original_case_id = ANY($1::uuid[]) AND r.external_status IN ('prepared','submitted_external','acknowledged_by_registry')`,
        [idList]
      );
      referralCount = Number(rr.rows[0].c);
    } catch {
      referralCount = 0;
    }
    const archivedCount = hasRegionWideReadAccess(req.user!)
      ? await pool.query('SELECT COUNT(*)::int AS c FROM digital_archives')
      : await pool.query('SELECT COUNT(*)::int AS c FROM digital_archives WHERE court_id = $1', [req.user!.court_id]);

    const byLevel = await pool.query(
      `SELECT c.court_level, COUNT(*)::int AS count FROM cases cs JOIN courts c ON c.id = cs.court_id
       WHERE cs.id = ANY($1::uuid[]) GROUP BY c.court_level`,
      [idList]
    );
    const levelLabels: Record<string, { so: string; en: string }> = {
      district_court: { so: 'Maxkamadaha Degmooyinka', en: 'District Courts' },
      regional_court: { so: 'Maxkamadda Gobolka', en: 'Regional Court' },
      court_of_appeal: { so: 'Maxkamadda Racfaanka', en: 'Court of Appeal' },
      supreme_court_external: { so: 'Maxkamadda Sare (Dibadda)', en: 'Supreme Court (External)' },
    };
    const casesByCourtLevel = (Object.keys(levelLabels) as CourtLevel[]).map((level) => ({
      court_level: level,
      label_so: levelLabels[level].so,
      label_en: levelLabels[level].en,
      count: Number(byLevel.rows.find((r: { court_level: string }) => r.court_level === level)?.count ?? 0),
    }));

    const byCategory = await pool.query(
      'SELECT case_type, COUNT(*)::int AS count FROM cases WHERE id = ANY($1::uuid[]) GROUP BY case_type ORDER BY count DESC',
      [idList]
    );
    const byStatus = await pool.query(
      'SELECT status, COUNT(*)::int AS count FROM cases WHERE id = ANY($1::uuid[]) GROUP BY status ORDER BY count DESC',
      [idList]
    );

    const upcomingHearingsRes = await pool.query(
      `SELECT h.id FROM hearings h JOIN cases cs ON cs.id = h.case_id
       WHERE h.status = 'scheduled' AND h.scheduled_date >= CURRENT_DATE AND cs.id = ANY($1::uuid[])
       ORDER BY h.scheduled_date ASC, h.scheduled_time ASC LIMIT 6`,
      [idList]
    );
    // Reuse hearings mapping through a lightweight inline fetch to keep dashboard self-contained.
    const hearingIds = upcomingHearingsRes.rows.map((r: { id: string }) => String(r.id));
    let upcomingHearings: unknown[] = [];
    if (hearingIds.length) {
      const detail = await pool.query(
        `SELECT h.*, cs.case_number, cs.title_so AS case_title_so, cs.title_en AS case_title_en, cs.confidentiality_level AS case_confidentiality,
                cs.assigned_judge_id AS case_assigned_judge_id,
                c.name_so AS court_name_so, c.name_en AS court_name_en,
                j.full_name_so AS presiding_judge_name_so, j.full_name_en AS presiding_judge_name_en
         FROM hearings h JOIN cases cs ON cs.id = h.case_id JOIN courts c ON c.id = h.court_id JOIN users j ON j.id = h.presiding_judge_id
         WHERE h.id = ANY($1::uuid[]) ORDER BY h.scheduled_date ASC, h.scheduled_time ASC`,
        [hearingIds]
      );
      upcomingHearings = detail.rows.map((r: Record<string, unknown>) => ({
        id: String(r.id),
        hearing_code: String(r.hearing_code),
        case_id: String(r.case_id),
        case_number: String(r.case_number),
        case_title_so: String(r.case_title_so),
        case_title_en: String(r.case_title_en),
        case_confidentiality: r.case_confidentiality,
        court_id: String(r.court_id),
        court_name_so: String(r.court_name_so),
        court_name_en: String(r.court_name_en),
        courtroom: String(r.courtroom),
        presiding_judge_id: String(r.presiding_judge_id),
        presiding_judge_name_so: String(r.presiding_judge_name_so),
        presiding_judge_name_en: String(r.presiding_judge_name_en),
        scheduled_date: String(r.scheduled_date).slice(0, 10),
        scheduled_time: String(r.scheduled_time).slice(0, 8),
        duration_minutes: Number(r.duration_minutes),
        hearing_type: r.hearing_type,
        status: r.status,
        procedural_minutes: (r.procedural_minutes as string | null) ?? null,
        recorded_by_id: r.recorded_by_id ? String(r.recorded_by_id) : null,
        is_demo_data: Boolean(r.is_demo_data),
        created_at: new Date(r.created_at as string).toISOString(),
        updated_at: new Date(r.updated_at as string).toISOString(),
      }));
    }

    const recentJudgmentsRes = await pool.query(
      `SELECT j.id FROM judgments j JOIN cases cs ON cs.id = j.case_id WHERE cs.id = ANY($1::uuid[]) ORDER BY j.created_at DESC LIMIT 6`,
      [idList]
    );
    let recentJudgments: unknown[] = [];
    const judgmentIds = recentJudgmentsRes.rows.map((r: { id: string }) => String(r.id));
    if (judgmentIds.length) {
      const detail = await pool.query(
        `SELECT j.*, cs.case_number, cs.title_so AS case_title_so, cs.title_en AS case_title_en, cs.confidentiality_level AS case_confidentiality,
                c.name_so AS court_name_so, c.name_en AS court_name_en,
                pj.full_name_so AS presiding_judge_name_so, pj.full_name_en AS presiding_judge_name_en,
                rb.full_name_en AS recorded_by_name, ab.full_name_en AS approved_by_name
         FROM judgments j JOIN cases cs ON cs.id = j.case_id JOIN courts c ON c.id = j.court_id
         JOIN users pj ON pj.id = j.presiding_judge_id JOIN users rb ON rb.id = j.recorded_by_id LEFT JOIN users ab ON ab.id = j.approved_by_id
         WHERE j.id = ANY($1::uuid[]) ORDER BY j.created_at DESC`,
        [judgmentIds]
      );
      recentJudgments = detail.rows.map((r: Record<string, unknown>) => ({
        id: String(r.id),
        judgment_number: String(r.judgment_number),
        case_id: String(r.case_id),
        case_number: String(r.case_number),
        case_title_so: String(r.case_title_so),
        case_title_en: String(r.case_title_en),
        case_confidentiality: r.case_confidentiality,
        court_id: String(r.court_id),
        court_name_so: String(r.court_name_so),
        court_name_en: String(r.court_name_en),
        presiding_judge_id: String(r.presiding_judge_id),
        presiding_judge_name_so: String(r.presiding_judge_name_so),
        presiding_judge_name_en: String(r.presiding_judge_name_en),
        judgment_type: r.judgment_type,
        title_so: String(r.title_so),
        title_en: String(r.title_en),
        legal_basis_so: String(r.legal_basis_so),
        legal_basis_en: String(r.legal_basis_en),
        operative_text_so: String(r.operative_text_so),
        operative_text_en: String(r.operative_text_en),
        status: r.status,
        recorded_by_id: String(r.recorded_by_id),
        recorded_by_name: String(r.recorded_by_name),
        approved_by_id: r.approved_by_id ? String(r.approved_by_id) : null,
        approved_by_name: (r.approved_by_name as string | null) ?? null,
        approved_at: r.approved_at ? new Date(r.approved_at as string).toISOString() : null,
        is_demo_data: Boolean(r.is_demo_data),
        created_at: new Date(r.created_at as string).toISOString(),
        updated_at: new Date(r.updated_at as string).toISOString(),
      }));
    }

    const pendingAppealsRes = await pool.query(
      `SELECT a.id FROM appeals a JOIN cases cs ON cs.id = a.original_case_id
       WHERE cs.id = ANY($1::uuid[]) AND a.status IN ('filed_pending_review','admitted','under_deliberation')
       ORDER BY a.filed_date DESC LIMIT 6`,
      [idList]
    );
    let pendingAppeals: unknown[] = [];
    const appealIds = pendingAppealsRes.rows.map((r: { id: string }) => String(r.id));
    if (appealIds.length) {
      const detail = await pool.query(
        `SELECT a.*, cs.case_number AS original_case_number, cs.title_so AS original_case_title_so, cs.title_en AS original_case_title_en,
                j.judgment_number AS appealed_judgment_number,
                oc.name_so AS originating_court_name_so, oc.name_en AS originating_court_name_en,
                ac.name_so AS appellate_court_name_so, ac.name_en AS appellate_court_name_en,
                aj.full_name_so AS assigned_judge_name_so, aj.full_name_en AS assigned_judge_name_en
         FROM appeals a JOIN cases cs ON cs.id = a.original_case_id JOIN judgments j ON j.id = a.appealed_judgment_id
         JOIN courts oc ON oc.id = a.originating_court_id JOIN courts ac ON ac.id = a.appellate_court_id LEFT JOIN users aj ON aj.id = a.assigned_judge_id
         WHERE a.id = ANY($1::uuid[]) ORDER BY a.filed_date DESC`,
        [appealIds]
      );
      pendingAppeals = detail.rows.map((r: Record<string, unknown>) => ({
        id: String(r.id),
        appeal_number: String(r.appeal_number),
        original_case_id: String(r.original_case_id),
        original_case_number: String(r.original_case_number),
        original_case_title_so: String(r.original_case_title_so),
        original_case_title_en: String(r.original_case_title_en),
        appealed_judgment_id: String(r.appealed_judgment_id),
        appealed_judgment_number: String(r.appealed_judgment_number),
        originating_court_id: String(r.originating_court_id),
        originating_court_name_so: String(r.originating_court_name_so),
        originating_court_name_en: String(r.originating_court_name_en),
        appellate_court_id: String(r.appellate_court_id),
        appellate_court_name_so: String(r.appellate_court_name_so),
        appellate_court_name_en: String(r.appellate_court_name_en),
        appellant_demo: String(r.appellant_demo),
        respondent_demo: String(r.respondent_demo),
        grounds_so: String(r.grounds_so),
        grounds_en: String(r.grounds_en),
        assigned_judge_id: r.assigned_judge_id ? String(r.assigned_judge_id) : null,
        assigned_judge_name_so: (r.assigned_judge_name_so as string | null) ?? null,
        assigned_judge_name_en: (r.assigned_judge_name_en as string | null) ?? null,
        status: r.status,
        appellate_summary_so: (r.appellate_summary_so as string | null) ?? null,
        appellate_summary_en: (r.appellate_summary_en as string | null) ?? null,
        filed_by_id: String(r.filed_by_id),
        decided_by_id: r.decided_by_id ? String(r.decided_by_id) : null,
        filed_date: String(r.filed_date).slice(0, 10),
        decision_date: r.decision_date ? String(r.decision_date).slice(0, 10) : null,
        is_demo_data: Boolean(r.is_demo_data),
        created_at: new Date(r.created_at as string).toISOString(),
        updated_at: new Date(r.updated_at as string).toISOString(),
      }));
    }

    let recentAudit: unknown[] = [];
    try {
      const auditRes = await pool.query('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 8');
      recentAudit = auditRes.rows.map((r: Record<string, unknown>) => ({
        id: Number(r.id),
        occurred_at: new Date(r.occurred_at as string).toISOString(),
        actor_id: r.actor_id ? String(r.actor_id) : null,
        actor_username: String(r.actor_username),
        actor_role: String(r.actor_role),
        action: String(r.action),
        entity_type: String(r.entity_type),
        entity_id: (r.entity_id as string | null) ?? null,
        outcome: r.outcome,
        details_json: (r.details_json as Record<string, unknown>) ?? {},
        ip_address: (r.ip_address as string | null) ?? null,
        user_agent: (r.user_agent as string | null) ?? null,
        prev_hash: String(r.prev_hash),
        entry_hash: String(r.entry_hash),
      }));
    } catch {
      recentAudit = [];
    }

    res.json({
      is_demo_data: true,
      role: req.user!.role,
      confidential_clearance: req.user!.confidential_clearance,
      confidential_hidden_count: hiddenCount,
      stats: {
        total_cases: Number(counts.rows[0].total),
        active_cases: Number(counts.rows[0].active),
        closed_cases: Number(counts.rows[0].closed),
        upcoming_hearings: Number(upcoming.rows[0].c),
        recent_judgments: Number(recentJudgmentsCount.rows[0].c),
        pending_appeals: Number(pendingAppealsCount.rows[0].c),
        pending_supreme_referrals: referralCount,
        archived_files: Number(archivedCount.rows[0].c),
      },
      cases_by_court_level: casesByCourtLevel,
      cases_by_category: byCategory.rows.map((r: { case_type: string; count: number }) => ({ case_type: r.case_type, count: Number(r.count) })),
      cases_by_status: byStatus.rows.map((r: { status: string; count: number }) => ({ status: r.status, count: Number(r.count) })),
      upcoming_hearings: upcomingHearings,
      recent_judgments: recentJudgments,
      pending_appeals: pendingAppeals,
      recent_audit: recentAudit,
      tasks: await buildDashboardTasks(req.user!, ids),
      role_label_so: ROLE_DEFINITIONS[req.user!.role].label_so,
      role_label_en: ROLE_DEFINITIONS[req.user!.role].label_en,
    });
  } catch (err) {
    next(err);
  }
});

interface ReportFilters {
  dateFrom?: string;
  dateTo?: string;
  courtId?: string;
  caseType?: string;
  status?: string;
}

function parseFilters(req: Request): ReportFilters {
  const get = (k: string) => (typeof req.query[k] === 'string' && req.query[k] ? String(req.query[k]) : undefined);
  return {
    dateFrom: get('date_from'),
    dateTo: get('date_to'),
    courtId: get('court_id'),
    caseType: get('case_type'),
    status: get('status'),
  };
}

async function buildReport(req: Request) {
  const pool = getPool();
  const { ids } = await visibleCaseIds(req);
  const idList = ids.length ? ids : ['00000000-0000-0000-0000-000000000000'];
  const f = parseFilters(req);
  const params: unknown[] = [idList];
  const clauses: string[] = ['cs.id = ANY($1::uuid[])'];
  const add = (clause: string, value: string) => {
    params.push(value);
    clauses.push(clause.replace('$?', `$${params.length}`));
  };
  if (f.dateFrom) add('cs.filing_date >= $?', f.dateFrom);
  if (f.dateTo) add('cs.filing_date <= $?', f.dateTo);
  if (f.courtId) add('cs.court_id = $?', f.courtId);
  if (f.caseType && f.caseType !== 'all') add('cs.case_type = $?', f.caseType);
  if (f.status && f.status !== 'all') add('cs.status = $?', f.status);
  const where = `WHERE ${clauses.join(' AND ')}`;

  const totals = await pool.query(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status IN ('closed','archived'))::int AS closed,
            COUNT(*) FILTER (WHERE status IN ('active','registered','scheduled','under_judgment'))::int AS active
     FROM cases cs ${where}`,
    params
  );
  const byCourt = await pool.query(
    `SELECT c.code, c.name_so, c.name_en, c.court_level, COUNT(cs.id)::int AS case_count
     FROM courts c LEFT JOIN cases cs ON cs.court_id = c.id AND cs.id = ANY($1::uuid[])
     ${f.dateFrom || f.dateTo || f.caseType || f.status ? '' : ''}
     GROUP BY c.id ORDER BY case_count DESC`,
    [idList]
  ).catch(async () => ({ rows: [] }));
  // Accurate by-court counts respecting filters:
  const byCourtFiltered = await pool.query(
    `SELECT c.code, c.name_so, c.name_en, c.court_level, COUNT(cs.id)::int AS case_count
     FROM cases cs JOIN courts c ON c.id = cs.court_id ${where}
     GROUP BY c.id ORDER BY case_count DESC`,
    params
  );
  void byCourt;

  const byType = await pool.query(
    `SELECT case_type, COUNT(*)::int AS count FROM cases cs ${where} GROUP BY case_type ORDER BY count DESC`,
    params
  );
  const byStatus = await pool.query(
    `SELECT status, COUNT(*)::int AS count FROM cases cs ${where} GROUP BY status ORDER BY count DESC`,
    params
  );
  const judgmentsInScope = await pool.query(
    `SELECT COUNT(*)::int AS c FROM judgments j JOIN cases cs ON cs.id = j.case_id ${where.replaceAll('cs.', 'cs.')}`,
    params
  );
  const appealsInScope = await pool.query(
    `SELECT COUNT(*)::int AS c FROM appeals a JOIN cases cs ON cs.id = a.original_case_id ${where}`,
    params
  );
  const archived = hasRegionWideReadAccess(req.user!)
    ? await pool.query('SELECT COUNT(*)::int AS c FROM digital_archives')
    : await pool.query('SELECT COUNT(*)::int AS c FROM digital_archives WHERE court_id = $1', [req.user!.court_id]);

  const agingRes = await pool.query(
    `SELECT
       COUNT(*) FILTER (WHERE CURRENT_DATE - filing_date BETWEEN 0 AND 30)::int AS d0_30,
       COUNT(*) FILTER (WHERE CURRENT_DATE - filing_date BETWEEN 31 AND 90)::int AS d31_90,
       COUNT(*) FILTER (WHERE CURRENT_DATE - filing_date BETWEEN 91 AND 180)::int AS d91_180,
       COUNT(*) FILTER (WHERE CURRENT_DATE - filing_date > 180)::int AS d180_plus
     FROM cases cs ${where} AND cs.status IN ('active','registered','scheduled','under_judgment')`,
    params
  );

  const total = Number(totals.rows[0].total);
  const closed = Number(totals.rows[0].closed);
  return {
    is_demo_data: true,
    filters: f,
    totals: {
      total_filtered_cases: total,
      active_cases: Number(totals.rows[0].active),
      closed_cases: closed,
      resolution_rate: total > 0 ? Math.round((closed / total) * 1000) / 10 : 0,
      judgments_recorded: Number(judgmentsInScope.rows[0].c),
      appeals_filed: Number(appealsInScope.rows[0].c),
      archived_volumes: Number(archived.rows[0].c),
    },
    cases_by_court: byCourtFiltered.rows.map((r: Record<string, unknown>) => ({
      court_code: String(r.code),
      court_name_so: String(r.name_so),
      court_name_en: String(r.name_en),
      court_level: String(r.court_level),
      case_count: Number(r.case_count),
    })),
    cases_by_category: byType.rows.map((r: { case_type: string; count: number }) => ({ case_type: r.case_type, count: Number(r.count) })),
    cases_by_status: byStatus.rows.map((r: { status: string; count: number }) => ({ status: r.status, count: Number(r.count) })),
    aging: {
      days_0_30: Number(agingRes.rows[0].d0_30),
      days_31_90: Number(agingRes.rows[0].d31_90),
      days_91_180: Number(agingRes.rows[0].d91_180),
      days_over_180: Number(agingRes.rows[0].d180_plus),
    },
  };
}

reportsRouter.get('/', requireAuth, requirePermission('reports:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const report = await buildReport(req);
    res.json({ report });
  } catch (err) {
    next(err);
  }
});

reportsRouter.get('/export.csv', requireAuth, requirePermission('reports:export'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const report = await buildReport(req);
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines: string[] = [];
    lines.push('# RCMS Sool Region — Judicial Administration Report (DEMO DATA / XOGTA TUSAALE)');
    lines.push('# Generated from PostgreSQL. Fictitious demo records only — not real court records.');
    lines.push(`# Generated at (EAT),Filters,From,${report.filters.dateFrom ?? ''},To,${report.filters.dateTo ?? ''}`);
    lines.push('');
    lines.push(['Section', 'Court Code', 'Court Name (SO)', 'Court Name (EN)', 'Court Level', 'Cases'].join(','));
    for (const c of report.cases_by_court) {
      lines.push(['By Court', c.court_code, c.court_name_so, c.court_name_en, getEnumLabel('en', 'courtLevel', c.court_level), c.case_count].map(esc).join(','));
    }
    lines.push('');
    lines.push(['Section', 'Category', 'Cases'].join(','));
    for (const c of report.cases_by_category) {
      lines.push(['By Category', getEnumLabel('en', 'caseType', c.case_type), c.count].map(esc).join(','));
    }
    lines.push('');
    lines.push(['Section', 'Status', 'Cases'].join(','));
    for (const c of report.cases_by_status) {
      lines.push(['By Status', getEnumLabel('en', 'caseStatus', c.status), c.count].map(esc).join(','));
    }
    lines.push('');
    lines.push(['Metric', 'Value'].join(','));
    lines.push(['Total filtered cases', report.totals.total_filtered_cases].join(','));
    lines.push(['Resolution rate (%)', report.totals.resolution_rate].join(','));
    lines.push(['Judgments recorded (in scope)', report.totals.judgments_recorded].join(','));
    lines.push(['Appeals filed (in scope)', report.totals.appeals_filed].join(','));
    lines.push(['Archived volumes', report.totals.archived_volumes].join(','));

    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'REPORT_EXPORTED_CSV',
      entityType: 'report',
      entityId: null,
      outcome: 'SUCCESS',
      details: { filters: report.filters },
      req,
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="rcms-sool-report-DEMO.csv"');
    res.setHeader('Cache-Control', 'no-store');
    res.send('\uFEFF' + lines.join('\n'));
  } catch (err) {
    next(err);
  }
});
