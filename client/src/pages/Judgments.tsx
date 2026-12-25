import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, FileSignature, Gavel, History, Lock, Pencil, RefreshCw, Scale } from 'lucide-react';
import type { Court, CourtCase, Judgment, JudgmentRevision } from '@rcms/shared';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatDateOnly, formatDateTime, useLang } from '../lib/i18n.js';
import {
  AlertBox,
  Card,
  ConfirmDialog,
  DetailRow,
  EmptyState,
  ErrorAlert,
  Field,
  GhostButton,
  GoldButton,
  Modal,
  PageHeader,
  SelectInput,
  Spinner,
  StatTile,
  StatusBadge,
  Tabs,
  TextArea,
  TextInput,
  useToasts,
} from '../components/ui.js';

type JudgmentTab = 'drafts' | 'approved';

interface DraftForm {
  case_id: string;
  presiding_judge_id: string;
  judgment_type: string;
  title_so: string;
  title_en: string;
  legal_basis_so: string;
  legal_basis_en: string;
  operative_text_so: string;
  operative_text_en: string;
}

const emptyDraft: DraftForm = {
  case_id: '',
  presiding_judge_id: '',
  judgment_type: 'final_judgment',
  title_so: '',
  title_en: '',
  legal_basis_so: '',
  legal_basis_en: '',
  operative_text_so: '',
  operative_text_en: '',
};

export default function JudgmentsPage() {
  const { t, lang, pick, enumLabel } = useLang();
  const { user, can } = useAuth();
  const toast = useToasts();

  const [judgments, setJudgments] = useState<Judgment[]>([]);
  const [cases, setCases] = useState<CourtCase[]>([]);
  const [courts, setCourts] = useState<Court[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<JudgmentTab>('drafts');
  const [search, setSearch] = useState('');

  const [draftOpen, setDraftOpen] = useState(false);
  const [draftForm, setDraftForm] = useState<DraftForm>(emptyDraft);
  const [declaration, setDeclaration] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [detail, setDetail] = useState<Judgment | null>(null);
  const [history, setHistory] = useState<JudgmentRevision[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [approveTarget, setApproveTarget] = useState<Judgment | null>(null);

  const [reviseOpen, setReviseOpen] = useState(false);
  const [reviseNotes, setReviseNotes] = useState('');
  const [reviseForm, setReviseForm] = useState({
    title_so: '',
    title_en: '',
    legal_basis_so: '',
    legal_basis_en: '',
    operative_text_so: '',
    operative_text_en: '',
  });
  const [reviseError, setReviseError] = useState<string | null>(null);

  const canRecord = can('judgments:record');
  const canApprove = can('judgments:approve');
  const isChief = user?.role === 'chief_justice';

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [judgmentsRes, casesRes, courtsRes] = await Promise.all([
        api.judgments(),
        api.cases('?limit=200'),
        api.courts().catch(() => ({ courts: [] as Court[] })),
      ]);
      setJudgments(judgmentsRes.judgments);
      setCases(casesRes.cases);
      setCourts(courtsRes.courts);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const courtLevel = (courtId: string) => courts.find((c) => c.id === courtId)?.court_level ?? '';

  const chiefOnlyTier = (j: Judgment) => ['court_of_appeal', 'supreme_court_external'].includes(courtLevel(j.court_id));

  const openDraft = () => {
    setDraftForm({
      ...emptyDraft,
      case_id: cases.find((c) => c.status === 'under_judgment')?.id ?? cases[0]?.id ?? '',
      presiding_judge_id: user?.id ?? '',
    });
    setDeclaration(false);
    setDraftError(null);
    setDraftOpen(true);
  };

  const openDetail = async (j: Judgment) => {
    setDetail(j);
    setHistory([]);
    setHistoryLoading(true);
    try {
      const res = await api.judgmentHistory(j.id);
      setHistory(res.revisions);
      setDetail(res.judgment);
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setHistoryLoading(false);
    }
  };

  const submitDraft = async () => {
    if (!declaration) {
      setDraftError(t('declarationRequired'));
      return;
    }
    if (!draftForm.case_id) {
      setDraftError(t('selectCaseFirst'));
      return;
    }
    setDraftError(null);
    setBusy(true);
    try {
      await api.createJudgment({
        case_id: draftForm.case_id,
        presiding_judge_id: draftForm.presiding_judge_id || undefined,
        judgment_type: draftForm.judgment_type,
        title_so: draftForm.title_so.trim(),
        title_en: draftForm.title_en.trim(),
        legal_basis_so: draftForm.legal_basis_so.trim(),
        legal_basis_en: draftForm.legal_basis_en.trim(),
        operative_text_so: draftForm.operative_text_so.trim(),
        operative_text_en: draftForm.operative_text_en.trim(),
        judicial_declaration: true,
      });
      toast.push('success', t('savedSuccessfully'));
      setDraftOpen(false);
      await load();
    } catch (e) {
      setDraftError(e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    if (!approveTarget) return;
    setBusy(true);
    try {
      const res = await api.approveJudgment(approveTarget.id);
      toast.push('success', t('judgmentApprovedMessage'));
      setApproveTarget(null);
      setDetail((prev) => (prev && prev.id === res.judgment.id ? res.judgment : prev));
      await load();
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : t('errorOccurred'));
      setApproveTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const openRevise = (j: Judgment) => {
    setDetail(j);
    setReviseNotes('');
    setReviseForm({
      title_so: j.title_so,
      title_en: j.title_en,
      legal_basis_so: j.legal_basis_so,
      legal_basis_en: j.legal_basis_en,
      operative_text_so: j.operative_text_so,
      operative_text_en: j.operative_text_en,
    });
    setReviseError(null);
    setReviseOpen(true);
  };

  const submitRevise = async () => {
    if (!detail) return;
    if (reviseNotes.trim().length < 10) {
      setReviseError(t('reasonTooShort'));
      return;
    }
    setReviseError(null);
    setBusy(true);
    try {
      const body: Record<string, unknown> = { notes: reviseNotes.trim() };
      for (const [key, value] of Object.entries(reviseForm)) {
        if (value !== (detail as unknown as Record<string, string>)[key]) body[key] = value;
      }
      const res = await api.reviseJudgment(detail.id, body);
      toast.push('success', t('judgmentRevisedMessage'));
      setReviseOpen(false);
      setDetail(res.judgment);
      await openDetail(res.judgment);
      await load();
    } catch (e) {
      setReviseError(e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const filtered = useMemo(() => {
    const byTab =
      tab === 'drafts'
        ? judgments.filter((j) => j.status === 'draft_pending_signature' || j.status === 'amended')
        : judgments.filter((j) => j.status === 'approved_issued' || j.status === 'sealed');
    const q = search.trim().toLowerCase();
    if (!q) return byTab;
    return byTab.filter((j) =>
      [j.judgment_number, j.case_number, j.title_so, j.title_en, j.recorded_by_name]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [judgments, tab, search]);

  const draftsCount = judgments.filter((j) => j.status === 'draft_pending_signature').length;
  const amendedCount = judgments.filter((j) => j.status === 'amended').length;
  const approvedCount = judgments.filter((j) => j.status === 'approved_issued' || j.status === 'sealed').length;

  const canRevise = (j: Judgment) => {
    if (!canRecord) return false;
    if (j.status === 'sealed') return false;
    if (j.status === 'approved_issued' || j.status === 'amended') return isChief || j.recorded_by_id === user?.id;
    return isChief || j.recorded_by_id === user?.id || j.presiding_judge_id === user?.id;
  };

  const canApproveJudgment = (j: Judgment) => {
    if (!canApprove || !canRecord) return false;
    if (j.status === 'approved_issued' || j.status === 'sealed') return false;
    if (chiefOnlyTier(j) && !isChief) return false;
    if (!isChief && j.recorded_by_id !== user?.id && j.presiding_judge_id !== user?.id) return false;
    return true;
  };

  return (
    <div>
      <PageHeader
        title={t('judgmentsTitle')}
        subtitle={t('judgmentsSubtitle')}
        actions={
          <>
            <GhostButton type="button" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> {t('refresh')}
            </GhostButton>
            {canRecord && (
              <GoldButton type="button" onClick={openDraft}>
                <FileSignature className="h-4 w-4" /> {t('recordJudgment')}
              </GoldButton>
            )}
          </>
        }
      />

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-4">
        <StatTile label={t('draftsTab')} value={draftsCount} accent={draftsCount > 0 ? 'amber' : 'navy'} />
        <StatTile label={t('revisionHistory')} value={amendedCount} />
        <StatTile label={t('approvedTab')} value={approvedCount} accent="emerald" />
        <StatTile label={t('judgmentAuthor')} value={judgments.length} accent="gold" />
      </div>

      <AlertBox kind="warning">
        <p className="font-semibold">{t('judicialExclusivityBanner')}</p>
        <p className="mt-1 text-xs">{t('judicialOnlyNotice')}</p>
      </AlertBox>

      <div className="mt-3">
        <AlertBox kind="info">
          <p className="font-semibold">{t('approvalPolicy')}</p>
          <p className="mt-1 text-xs leading-relaxed">{t('approvalPolicyText')}</p>
        </AlertBox>
      </div>

      <Card className="mt-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 pt-3">
          <Tabs<JudgmentTab>
            active={tab}
            onChange={setTab}
            tabs={[
              { id: 'drafts', label: t('draftsTab'), count: draftsCount + amendedCount, icon: <Pencil className="h-4 w-4" /> },
              { id: 'approved', label: t('approvedTab'), count: approvedCount, icon: <CheckCircle2 className="h-4 w-4" /> },
            ]}
          />
          <div className="mb-2 w-full max-w-xs">
            <TextInput placeholder={t('search')} value={search} onChange={(e) => setSearch(e.target.value)} aria-label={t('search')} />
          </div>
        </div>

        {loading ? (
          <Spinner />
        ) : error ? (
          <div className="p-4">
            <ErrorAlert message={error} onRetry={() => void load()} />
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState message={tab === 'drafts' ? t('noDraftJudgments') : t('noRecords')} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-navy-50 text-navy-900">
                <tr>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('judgmentNumber')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('caseNumber')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('judgmentType')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('judgmentAuthor')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('status')}</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide">{t('actions')}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((j) => (
                  <tr key={j.id} className="border-b border-slate-100 align-top hover:bg-slate-50">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-bold text-navy-900">{j.judgment_number}</td>
                    <td className="max-w-[220px] px-4 py-3">
                      <span className="block font-mono text-xs font-semibold">{j.case_number}</span>
                      <span className="block truncate text-[11px] text-slate-500">{pick(j.title_so, j.title_en)}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{enumLabel('judgmentType', j.judgment_type)}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {j.recorded_by_name ?? '—'}
                      <span className="block text-[11px] text-slate-400">{formatDateTime(j.created_at)}</span>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge value={j.status} label={enumLabel('judgmentStatus', j.status)} />
                      {chiefOnlyTier(j) && (
                        <span className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-amber-700">
                          <Lock className="h-3 w-3" /> {t('onlyChiefMayApproveTier')}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex flex-wrap justify-end gap-2">
                        <GhostButton type="button" onClick={() => void openDetail(j)}>
                          <Gavel className="h-4 w-4" /> {t('viewDetails')}
                        </GhostButton>
                        {canRevise(j) && (
                          <GhostButton type="button" onClick={() => openRevise(j)}>
                            <Pencil className="h-4 w-4" /> {t('reviseJudgment')}
                          </GhostButton>
                        )}
                        {canApproveJudgment(j) && (
                          <GhostButton type="button" onClick={() => setApproveTarget(j)}>
                            <CheckCircle2 className="h-4 w-4" /> {t('approveJudgment')}
                          </GhostButton>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* drafting modal */}
      <Modal open={draftOpen} onClose={() => setDraftOpen(false)} title={t('recordJudgment')} subtitle={t('judgmentWorkspace')} wide>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitDraft();
          }}
          className="space-y-4"
        >
          <AlertBox kind="warning">{t('judicialExclusivityBanner')}</AlertBox>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={t('caseNumber')} required>
              <SelectInput value={draftForm.case_id} onChange={(e) => setDraftForm({ ...draftForm, case_id: e.target.value })} required>
                <option value="">{t('selectPlaceholder')}</option>
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.case_number} — {pick(c.title_so, c.title_en)}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label={t('judgmentType')} required>
              <SelectInput value={draftForm.judgment_type} onChange={(e) => setDraftForm({ ...draftForm, judgment_type: e.target.value })}>
                {['final_judgment', 'interlocutory_order', 'consent_decree', 'dismissal', 'appellate_ruling'].map((s) => (
                  <option key={s} value={s}>
                    {enumLabel('judgmentType', s)}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label={t('judgmentTitle')} required>
              <TextInput
                value={draftForm.title_so}
                onChange={(e) => setDraftForm({ ...draftForm, title_so: e.target.value })}
                placeholder="Cinwaanka (SO)"
                required
              />
            </Field>
            <Field label={t('judgmentTitle')} required>
              <TextInput
                value={draftForm.title_en}
                onChange={(e) => setDraftForm({ ...draftForm, title_en: e.target.value })}
                placeholder="Title (EN)"
                required
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={`${t('legalBasis')} (SO)`} required>
              <TextArea value={draftForm.legal_basis_so} onChange={(e) => setDraftForm({ ...draftForm, legal_basis_so: e.target.value })} rows={3} required />
            </Field>
            <Field label={`${t('legalBasis')} (EN)`} required>
              <TextArea value={draftForm.legal_basis_en} onChange={(e) => setDraftForm({ ...draftForm, legal_basis_en: e.target.value })} rows={3} required />
            </Field>
            <Field label={`${t('operativeText')} (SO)`} required>
              <TextArea
                value={draftForm.operative_text_so}
                onChange={(e) => setDraftForm({ ...draftForm, operative_text_so: e.target.value })}
                rows={5}
                required
              />
            </Field>
            <Field label={`${t('operativeText')} (EN)`} required>
              <TextArea
                value={draftForm.operative_text_en}
                onChange={(e) => setDraftForm({ ...draftForm, operative_text_en: e.target.value })}
                rows={5}
                required
              />
            </Field>
          </div>

          <label className="flex items-start gap-3 rounded-lg border border-gold-300 bg-gold-100/40 px-3 py-2 text-xs leading-relaxed text-navy-900">
            <input
              type="checkbox"
              checked={declaration}
              onChange={(e) => setDeclaration(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-400"
            />
            <span>{t('judicialDeclaration')}</span>
          </label>

          {draftError && <AlertBox kind="error">{draftError}</AlertBox>}

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <GhostButton type="button" onClick={() => setDraftOpen(false)}>
              {t('cancel')}
            </GhostButton>
            <GoldButton type="submit" disabled={busy || !declaration}>
              <Scale className="h-4 w-4" /> {t('recordJudgment')}
            </GoldButton>
          </div>
        </form>
      </Modal>

      {/* judgment detail + history */}
      <Modal
        open={Boolean(detail) && !reviseOpen}
        onClose={() => setDetail(null)}
        title={detail ? `${detail.judgment_number} — ${t('judgmentDetails')}` : ''}
        subtitle={detail ? `${detail.case_number} · ${pick(detail.title_so, detail.title_en)}` : undefined}
        wide
      >
        {detail && (
          <div className="space-y-5">
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <DetailRow label={t('status')}>
                <StatusBadge value={detail.status} label={enumLabel('judgmentStatus', detail.status)} />
              </DetailRow>
              <DetailRow label={t('judgmentType')}>{enumLabel('judgmentType', detail.judgment_type)}</DetailRow>
              <DetailRow label={t('judgmentAuthor')}>
                {detail.recorded_by_name ?? '—'}
                <span className="block text-[11px] text-slate-400">{formatDateTime(detail.created_at)}</span>
              </DetailRow>
              <DetailRow label={t('approvalHistory')}>
                {detail.approved_by_name ? (
                  <>
                    {detail.approved_by_name}
                    <span className="block text-[11px] text-slate-400">{formatDateTime(detail.approved_at)}</span>
                  </>
                ) : (
                  <span className="text-slate-500">{t('draftsTab')}</span>
                )}
              </DetailRow>
              <DetailRow label={t('court')}>{pick(detail.court_name_so, detail.court_name_en)}</DetailRow>
              <DetailRow label={t('judgeAssigned')}>
                {pick(detail.presiding_judge_name_so, detail.presiding_judge_name_en)}
              </DetailRow>
            </dl>

            <section>
              <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-600">{t('legalBasis')}</h4>
              <p className="whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-sm leading-relaxed text-slate-800">
                {pick(detail.legal_basis_so, detail.legal_basis_en)}
              </p>
              <h4 className="mb-1 mt-3 text-xs font-semibold uppercase tracking-wide text-slate-600">{t('operativeText')}</h4>
              <p className="whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-sm leading-relaxed text-slate-800">
                {pick(detail.operative_text_so, detail.operative_text_en)}
              </p>
            </section>

            <section>
              <h4 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <History className="h-4 w-4" /> {t('revisionHistory')}
              </h4>
              {historyLoading ? (
                <Spinner />
              ) : history.length === 0 ? (
                <EmptyState message={t('noRecords')} />
              ) : (
                <ul className="space-y-2">
                  {history.map((rev) => (
                    <li key={rev.id} className="rounded-lg border border-slate-200 px-3 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium text-navy-900">
                          {t('revisionNumber')} {rev.revision_number} — {enumLabel('judgmentStatus', rev.new_status)}
                        </span>
                        <span className="text-[11px] text-slate-500">{formatDateTime(rev.revised_at)}</span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {pick(rev.revised_by_name_so, rev.revised_by_name_en) ?? '—'}
                      </p>
                      <p className="mt-1 text-xs text-slate-700">“{rev.notes}”</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
              <GhostButton type="button" onClick={() => setDetail(null)}>
                {t('close')}
              </GhostButton>
              {canRevise(detail) && (
                <GhostButton type="button" onClick={() => openRevise(detail)}>
                  <Pencil className="h-4 w-4" /> {t('reviseJudgment')}
                </GhostButton>
              )}
              {canApproveJudgment(detail) && (
                <GoldButton type="button" onClick={() => setApproveTarget(detail)}>
                  <CheckCircle2 className="h-4 w-4" /> {t('approveJudgment')}
                </GoldButton>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* revision modal */}
      <Modal open={reviseOpen} onClose={() => setReviseOpen(false)} title={t('reviseJudgment')} subtitle={detail?.judgment_number} wide>
        {detail && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitRevise();
            }}
            className="space-y-4"
          >
            {detail.status !== 'draft_pending_signature' && <AlertBox kind="warning">{t('cannotEditApproved')}</AlertBox>}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label={`${t('judgmentTitle')} (SO)`}>
                <TextInput value={reviseForm.title_so} onChange={(e) => setReviseForm({ ...reviseForm, title_so: e.target.value })} />
              </Field>
              <Field label={`${t('judgmentTitle')} (EN)`}>
                <TextInput value={reviseForm.title_en} onChange={(e) => setReviseForm({ ...reviseForm, title_en: e.target.value })} />
              </Field>
              <Field label={`${t('legalBasis')} (SO)`}>
                <TextArea value={reviseForm.legal_basis_so} onChange={(e) => setReviseForm({ ...reviseForm, legal_basis_so: e.target.value })} rows={3} />
              </Field>
              <Field label={`${t('legalBasis')} (EN)`}>
                <TextArea value={reviseForm.legal_basis_en} onChange={(e) => setReviseForm({ ...reviseForm, legal_basis_en: e.target.value })} rows={3} />
              </Field>
              <Field label={`${t('operativeText')} (SO)`}>
                <TextArea
                  value={reviseForm.operative_text_so}
                  onChange={(e) => setReviseForm({ ...reviseForm, operative_text_so: e.target.value })}
                  rows={4}
                />
              </Field>
              <Field label={`${t('operativeText')} (EN)`}>
                <TextArea
                  value={reviseForm.operative_text_en}
                  onChange={(e) => setReviseForm({ ...reviseForm, operative_text_en: e.target.value })}
                  rows={4}
                />
              </Field>
            </div>
            <Field label={t('revisionNotes')} required hint={t('workflowReasonNote')}>
              <TextArea value={reviseNotes} onChange={(e) => setReviseNotes(e.target.value)} rows={3} required />
            </Field>
            {reviseError && <AlertBox kind="error">{reviseError}</AlertBox>}
            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
              <GhostButton type="button" onClick={() => setReviseOpen(false)}>
                {t('cancel')}
              </GhostButton>
              <GoldButton type="submit" disabled={busy || reviseNotes.trim().length < 10}>
                <Pencil className="h-4 w-4" /> {t('reviseJudgment')}
              </GoldButton>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(approveTarget)}
        title={t('approveConfirmTitle')}
        message={t('approveConfirmBody')}
        confirmLabel={t('approveJudgment')}
        busy={busy}
        onConfirm={() => void approve()}
        onClose={() => setApproveTarget(null)}
      >
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700">
          {approveTarget?.judgment_number} · {approveTarget?.case_number}
        </p>
      </ConfirmDialog>
    </div>
  );
}
