import type {
  Appeal,
  AppealTransfer,
  AssignmentQueueItem,
  AuditLogEntry,
  BackupRecord,
  CaseDocument,
  Court,
  CourtCase,
  CaseAssignment,
  CaseClosure,
  CaseDetailBundle,
  CaseReview,
  CaseReviewQueueItem,
  CaseTimelineEvent,
  DashboardSummary,
  DigitalArchive,
  Hearing,
  Judgment,
  JudgmentRevision,
  SupremeCourtReferral,
  SystemSettingItem,
  UserProfile,
} from '@rcms/shared';

const BASE = '/api/v1';

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    credentials: 'include',
    headers: init?.body instanceof FormData ? undefined : { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let code = 'ERROR';
    try {
      const data = (await res.json()) as { message?: string; error?: string };
      if (data.message) message = data.message;
      if (data.error) code = data.error;
    } catch {
      // non-JSON error body
    }
    throw new ApiError(res.status, code, message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

async function downloadBlob(path: string): Promise<Blob> {
  const res = await fetch(`${BASE}${path}`, { credentials: 'include' });
  if (!res.ok) {
    let message = `Download failed (${res.status})`;
    try {
      const data = (await res.json()) as { message?: string };
      if (data.message) message = data.message;
    } catch {
      // ignore
    }
    throw new ApiError(res.status, 'DOWNLOAD_ERROR', message);
  }
  return res.blob();
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export interface LoginResponse {
  user: UserProfile;
  permissions: string[];
}

export const api = {
  // Auth
  login: (username: string, password: string) =>
    request<LoginResponse>('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  me: () => request<LoginResponse>('/auth/me'),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean }>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  // Dashboard & reports
  dashboard: () => request<DashboardSummary>('/reports/dashboard'),
  report: (qs: string) => request<{ report: ReportData }>(`/reports${qs}`),
  exportReportCsv: async (qs: string) => {
    const blob = await downloadBlob(`/reports/export.csv${qs}`);
    saveBlob(blob, 'rcms-sool-report-DEMO.csv');
  },

  // Courts
  courts: () => request<{ courts: Court[] }>('/courts'),
  createCourt: (body: unknown) => request<{ court: Court }>('/courts', { method: 'POST', body: JSON.stringify(body) }),
  updateCourt: (id: string, body: unknown) =>
    request<{ court: Court }>(`/courts/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),

  // Users
  users: (qs = '') => request<{ users: UserProfile[] }>(`/users${qs}`),
  judicialOfficers: () => request<{ users: UserProfile[] }>('/users/judicial-officers'),
  createUser: (body: unknown) => request<{ user: UserProfile }>('/users', { method: 'POST', body: JSON.stringify(body) }),
  updateUser: (id: string, body: unknown) =>
    request<{ user: UserProfile }>(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),

  // Cases
  cases: (qs = '') => request<{ cases: CourtCase[]; total: number; hiddenConfidentialCount: number }>(`/cases${qs}`),
  caseWorkspace: (id: string) => request<CaseDetailBundle & { closures: CaseClosure[] }>(`/cases/${id}/workspace`),
  caseTimeline: (id: string) => request<{ timeline: CaseTimelineEvent[] }>(`/cases/${id}/timeline`),
  // Registrar review
  reviewQueue: () =>
    request<{ items: CaseReviewQueueItem[]; pendingCount: number; returnedCount: number }>('/cases/review-queue'),
  reviewCase: (id: string, body: { decision: 'accepted' | 'returned_for_correction'; reason?: string; notes?: string }) =>
    request<{ review: CaseReview; case: CourtCase }>(`/cases/${id}/review`, { method: 'POST', body: JSON.stringify(body) }),
  caseReviews: (id: string) => request<{ reviews: CaseReview[] }>(`/cases/${id}/reviews`),
  // Judicial assignment
  assignmentQueue: (scope: 'pending' | 'all' = 'pending') =>
    request<{ items: AssignmentQueueItem[]; scope: string; judges: UserProfile[] }>(`/cases/assignment-queue?scope=${scope}`),
  assignCase: (id: string, body: { judge_id: string; reason?: string }) =>
    request<{ assignment: CaseAssignment; case: CourtCase }>(`/cases/${id}/assign`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  caseAssignments: (id: string) => request<{ assignments: CaseAssignment[] }>(`/cases/${id}/assignments`),
  // Case closure
  closeCase: (id: string, body: { closure_type: string; reason_so: string; reason_en: string }) =>
    request<{ closure: CaseClosure; case: CourtCase }>(`/cases/${id}/closure`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  caseClosureHistory: (id: string) =>
    request<{ closures: CaseClosure[]; closure: CaseClosure | null }>(`/cases/${id}/closure`),
  caseDetail: (id: string) =>
    request<{ case: CourtCase; documents: CaseDocument[]; confidentialAccess: unknown[] }>(`/cases/${id}`),
  createCase: (body: unknown) => request<{ case: CourtCase }>('/cases', { method: 'POST', body: JSON.stringify(body) }),
  updateCase: (id: string, body: unknown) =>
    request<{ case: CourtCase }>(`/cases/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  grantCaseAccess: (id: string, body: unknown) =>
    request<{ ok: boolean }>(`/cases/${id}/confidential-access`, { method: 'POST', body: JSON.stringify(body) }),
  revokeCaseAccess: (id: string, userId: string) =>
    request<{ ok: boolean }>(`/cases/${id}/confidential-access/${userId}`, { method: 'DELETE' }),

  // Documents
  uploadDocument: (formData: FormData) =>
    request<{ document: CaseDocument }>('/documents', { method: 'POST', body: formData }),
  downloadDocument: async (id: string, filename: string) => {
    const blob = await downloadBlob(`/documents/${id}/download`);
    saveBlob(blob, filename);
  },
  verifyDocument: (id: string) =>
    request<{ valid: boolean; exists: boolean; expectedHash: string; computedHash: string | null }>(
      `/documents/${id}/verify-integrity`,
      { method: 'POST' }
    ),

  // Hearings
  hearings: (qs = '') => request<{ hearings: Hearing[] }>(`/hearings${qs}`),
  createHearing: (body: unknown) => request<{ hearing: Hearing }>('/hearings', { method: 'POST', body: JSON.stringify(body) }),
  updateHearing: (id: string, body: unknown) =>
    request<{ hearing: Hearing }>(`/hearings/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  hearingConflicts: (qs: string) =>
    request<{
      conflicts: { courtroom: ScheduleConflictItem[]; judge: ScheduleConflictItem[] };
      hasCourtroomConflict: boolean;
      hasJudgeConflict: boolean;
    }>(`/hearings/conflicts?${qs}`),
  recordHearingOutcome: (id: string, body: unknown) =>
    request<{ hearing: Hearing; nextHearing: Hearing | null }>(`/hearings/${id}/outcome`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Judgments
  judgments: (qs = '') => request<{ judgments: Judgment[] }>(`/judgments${qs}`),
  createJudgment: (body: unknown) =>
    request<{ judgment: Judgment }>('/judgments', { method: 'POST', body: JSON.stringify(body) }),
  approveJudgment: (id: string) =>
    request<{ judgment: Judgment }>(`/judgments/${id}/approve`, { method: 'POST' }),
  reviseJudgment: (id: string, body: unknown) =>
    request<{ judgment: Judgment; revision: JudgmentRevision | null }>(`/judgments/${id}/revise`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  judgmentHistory: (id: string) =>
    request<{
      judgment: Judgment;
      revisions: JudgmentRevision[];
      author: { id: string; name_so: string | null; name_en: string | null; recorded_at: string | null };
      approval: { id: string; name: string | null; approved_at: string | null } | null;
    }>(`/judgments/${id}/revisions`),

  // Appeals & referrals
  appeals: (qs = '') => request<{ appeals: Appeal[] }>(`/appeals${qs}`),
  createAppeal: (body: unknown) => request<{ appeal: Appeal }>('/appeals', { method: 'POST', body: JSON.stringify(body) }),
  adjudicateAppeal: (id: string, body: unknown) =>
    request<{ appeal: Appeal }>(`/appeals/${id}/adjudicate`, { method: 'POST', body: JSON.stringify(body) }),
  appealTransfers: (id: string) => request<{ transfers: AppealTransfer[] }>(`/appeals/${id}/transfers`),
  transferAppeal: (id: string, body: { to_court_id: string; reason: string }) =>
    request<{ transfer: AppealTransfer; appeal: Appeal }>(`/appeals/${id}/transfer`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  referrals: () => request<{ referrals: SupremeCourtReferral[] }>('/appeals/supreme-referrals'),
  createReferral: (body: unknown) =>
    request<{ referral: SupremeCourtReferral }>('/appeals/supreme-referrals', { method: 'POST', body: JSON.stringify(body) }),
  updateReferral: (id: string, body: unknown) =>
    request<{ referral: SupremeCourtReferral }>(`/appeals/supreme-referrals/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  // Archives
  archives: (qs = '') => request<{ archives: DigitalArchive[] }>(`/archives${qs}`),
  archiveDetail: (id: string) => request<{ archive: DigitalArchive; documents: CaseDocument[] }>(`/archives/${id}`),
  createArchive: (body: unknown) =>
    request<{ archive: DigitalArchive }>('/archives', { method: 'POST', body: JSON.stringify(body) }),
  transferCaseToArchive: (body: unknown) =>
    request<{ archive: DigitalArchive }>('/archives/transfer', { method: 'POST', body: JSON.stringify(body) }),

  // Audit
  auditLogs: (qs = '') =>
    request<{ logs: AuditLogEntry[]; total: number }>(`/audit-logs${qs}`),
  verifyAuditChain: () =>
    request<{ verification: { valid: boolean; totalEntries: number; verifiedEntries: number; brokenAtId?: number; reason?: string } }>(
      '/audit-logs/verify-chain',
      { method: 'POST' }
    ),

  // Settings & backups
  settings: () => request<{ settings: SystemSettingItem[] }>('/settings'),
  updateSetting: (key: string, valueJson: Record<string, unknown>) =>
    request<{ setting: SystemSettingItem }>(`/settings/${encodeURIComponent(key)}`, {
      method: 'PUT',
      body: JSON.stringify({ value_json: valueJson }),
    }),
  backups: () =>
    request<{ backups: BackupRecord[]; storage: StorageMetrics }>('/settings/backups'),
  createBackup: () => request<{ backup: BackupRecord; storage: StorageMetrics }>('/settings/backups', { method: 'POST' }),
};

export interface ScheduleConflictItem {
  id: string;
  hearing_code: string;
  courtroom: string;
  scheduled_date: string;
  scheduled_time: string;
  scheduled_end_time: string;
  judge_name_en: string;
  judge_name_so: string;
}

export interface StorageMetrics {
  documentsDir: string;
  backupsDir: string;
  documentFileCount: number;
  totalDocumentBytes: number;
  backupFileCount: number;
  totalBackupBytes: number;
  maxUploadMb: number;
}

export interface ReportData {
  is_demo_data: boolean;
  filters: Record<string, string | undefined>;
  totals: {
    total_filtered_cases: number;
    active_cases: number;
    closed_cases: number;
    resolution_rate: number;
    judgments_recorded: number;
    appeals_filed: number;
    archived_volumes: number;
  };
  cases_by_court: Array<{
    court_code: string;
    court_name_so: string;
    court_name_en: string;
    court_level: string;
    case_count: number;
  }>;
  cases_by_category: Array<{ case_type: string; count: number }>;
  cases_by_status: Array<{ status: string; count: number }>;
  aging: { days_0_30: number; days_31_90: number; days_91_180: number; days_over_180: number };
}
