import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarClock,
  Download,
  FileText,
  Gavel,
  History,
  Lock,
  Scale,
  KeyRound,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  XCircle,
} from 'lucide-react';
import { ROLE_DEFINITIONS } from '@rcms/shared';
import type { CaseClosure, CaseDetailBundle, CaseTimelineEvent, CourtCase, UserProfile } from '@rcms/shared';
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
  StatusBadge,
  Tabs,
  TextArea,
  TextInput,
  useToasts,
} from '../components/ui.js';

type DetailTab = 'overview' | 'parties' | 'documents' | 'hearings' | 'judgments' | 'appeals' | 'timeline' | 'history';

interface Workspace extends CaseDetailBundle {
  closures: CaseClosure[];
}

const CLOSURE_TYPES = ['final_judgment', 'settlement', 'withdrawal', 'transfer_out', 'other'] as const;

export default function CaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { t, lang, pick, enumLabel } = useLang();
  const { user, can } = useAuth();
  const toast = useToasts();

  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<DetailTab>('overview');
  const [verifyState, setVerifyState] = useState<Record<string, 'valid' | 'invalid'>>({});

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [uploadForm, setUploadForm] = useState({ title_so: '', title_en: '', document_type: 'case_filing' });
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [grantUserId, setGrantUserId] = useState('');
  const [grantReason, setGrantReason] = useState('');
  const [grantError, setGrantError] = useState<string | null>(null);
  const [grantBusy, setGrantBusy] = useState(false);

  const [closeOpen, setCloseOpen] = useState(false);
  const [closeConfirm, setCloseConfirm] = useState(false);
  const [closureForm, setClosureForm] = useState({ closure_type: 'final_judgment', reason_so: '', reason_en: '' });
  const [closureError, setClosureError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.caseWorkspace(id);
      setWorkspace(res as Workspace);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setLoading(false);
    }
  }, [id, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (tab !== 'documents' || !can('users:view')) return;
    void api
      .users()
      .then((res) => setUsers(res.users))
      .catch(() => setUsers([]));
  }, [tab, can]);

  const kase: CourtCase | null = workspace?.case ?? null;
  const isClosed = Boolean(kase && ['closed', 'archived'].includes(kase.status));
  const privileged = Boolean(
    kase &&
      (kase.confidentiality_level === 'public_record' ||
        (kase as unknown as { has_confidential_access?: boolean })?.has_confidential_access ||
        (user && ['chief_justice', 'judge'].includes(user.role)) ||
        (user && kase.assigned_judge_id === user.id))
  );

  const canClose = can('cases:close_judicial');
  const canUpload = can('documents:upload');
  const canManageConf = can('cases:manage_confidential_access');
  const canDownload = can('documents:download');
  const canVerify = can('documents:verify_integrity');

  const governanceEvents = useMemo(
    () =>
      (workspace?.timeline ?? []).filter((e) =>
        ['review', 'assignment', 'closure', 'judgment_approval', 'appeal_transfer', 'judgment_revision'].includes(e.kind)
      ),
    [workspace]
  );

  const timelineIcon = (kind: CaseTimelineEvent['kind']) => {
    switch (kind) {
      case 'review':
        return <ShieldCheck className="h-4 w-4 text-sky-700" />;
      case 'assignment':
        return <Users className="h-4 w-4 text-indigo-700" />;
      case 'hearing':
      case 'hearing_outcome':
        return <CalendarClock className="h-4 w-4 text-navy-700" />;
      case 'judgment':
      case 'judgment_approval':
      case 'judgment_revision':
        return <Gavel className="h-4 w-4 text-gold-600" />;
      case 'appeal':
      case 'appeal_transfer':
        return <Scale className="h-4 w-4 text-violet-700" />;
      case 'closure':
        return <XCircle className="h-4 w-4 text-slate-700" />;
      case 'document':
        return <FileText className="h-4 w-4 text-slate-600" />;
      default:
        return <History className="h-4 w-4 text-slate-500" />;
    }
  };

  const submitClosure = async () => {
    if (!kase) return;
    if (closureForm.reason_so.trim().length < 10 || closureForm.reason_en.trim().length < 10) {
      setClosureError(t('reasonTooShort'));
      return;
    }
    setClosureError(null);
    setBusy(true);
    try {
      await api.closeCase(kase.id, {
        closure_type: closureForm.closure_type,
        reason_so: closureForm.reason_so.trim(),
        reason_en: closureForm.reason_en.trim(),
      });
      toast.push('success', t('closureSuccess'));
      setCloseConfirm(false);
      setCloseOpen(false);
      setClosureForm({ closure_type: 'final_judgment', reason_so: '', reason_en: '' });
      await load();
    } catch (e) {
      setClosureError(e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const submitUpload = async () => {
    if (!kase) return;
    if (!uploadFile) {
      setUploadError(lang === 'so' ? 'Dooro fayl.' : 'Select a file.');
      return;
    }
    const fd = new FormData();
    fd.append('file', uploadFile);
    fd.append('case_id', kase.id);
    fd.append('title_so', uploadForm.title_so || uploadFile.name);
    fd.append('title_en', uploadForm.title_en || uploadFile.name);
    fd.append('document_type', uploadForm.document_type);
    setUploadError(null);
    setUploadBusy(true);
    try {
      await api.uploadDocument(fd);
      toast.push('success', t('savedSuccessfully'));
      setUploadForm({ title_so: '', title_en: '', document_type: 'case_filing' });
      setUploadFile(null);
      await load();
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setUploadBusy(false);
    }
  };

  const submitGrant = async () => {
    if (!kase) return;
    if (!grantUserId) {
      setGrantError(lang === 'so' ? 'Dooro isticmaale.' : 'Select a user.');
      return;
    }
    if (grantReason.trim().length < 3) {
      setGrantError(t('reasonRequired'));
      return;
    }
    setGrantError(null);
    setGrantBusy(true);
    try {
      await api.grantCaseAccess(kase.id, { user_id: grantUserId, reason: grantReason.trim() });
      toast.push('success', t('savedSuccessfully'));
      setGrantUserId('');
      setGrantReason('');
      await load();
    } catch (e) {
      setGrantError(e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setGrantBusy(false);
    }
  };

  const revokeGrant = async (userId: string) => {
    if (!kase) return;
    try {
      await api.revokeCaseAccess(kase.id, userId);
      toast.push('success', t('savedSuccessfully'));
      await load();
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : t('errorOccurred'));
    }
  };

  const verifyDoc = async (docId: string) => {
    try {
      const res = await api.verifyDocument(docId);
      setVerifyState((prev) => ({ ...prev, [docId]: res.valid ? 'valid' : 'invalid' }));
      toast.push(res.valid ? 'success' : 'error', res.valid ? t('integrityMatch') : t('integrityMismatch'));
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : t('errorOccurred'));
    }
  };

  if (loading) {
    return (
      <div>
        <Spinner label={t('loadingDetails')} />
      </div>
    );
  }

  if (error || !workspace || !kase) {
    return (
      <div>
        <PageHeader title={t('caseDetailTitle')} />
        <ErrorAlert message={error ?? t('caseNotFound')} onRetry={() => void load()} />
        <div className="mt-4">
          <GhostButton type="button" onClick={() => navigate('/cases')}>
            <ArrowLeft className="h-4 w-4" /> {t('backToCases')}
          </GhostButton>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={`${kase.case_number} — ${t('caseDetailTitle')}`}
        subtitle={pick(kase.title_so, kase.title_en)}
        actions={
          <>
            <GhostButton type="button" onClick={() => navigate('/cases')}>
              <ArrowLeft className="h-4 w-4" /> {t('backToCases')}
            </GhostButton>
            {canClose && !isClosed && (
              <GoldButton type="button" onClick={() => setCloseOpen(true)}>
                <XCircle className="h-4 w-4" /> {t('closeCase')}
              </GoldButton>
            )}
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t('status')}:</span>
        <StatusBadge value={kase.status} label={enumLabel('caseStatus', kase.status)} />
        <StatusBadge value={kase.confidentiality_level} label={enumLabel('confidentiality', kase.confidentiality_level)} />
        <span className="text-xs text-slate-500">
          {pick(kase.court_name_so, kase.court_name_en)} · {enumLabel('caseType', kase.case_type)} ·{' '}
          {formatDateOnly(kase.filing_date)}
        </span>
        {kase.confidentiality_level !== 'public_record' && !privileged && (
          <span className="ml-auto flex items-center gap-1 text-[11px] font-semibold text-amber-700">
            <Lock className="h-3.5 w-3.5" /> {t('confidentialCaseNotice')}
          </span>
        )}
      </div>

      {isClosed && (
        <div className="mb-4">
          <AlertBox kind="warning">{t('closedCaseLocked')}</AlertBox>
        </div>
      )}

      <Card className="overflow-hidden">
        <div className="px-3 pt-2">
          <Tabs<DetailTab>
            active={tab}
            onChange={setTab}
            tabs={[
              { id: 'overview', label: t('tabOverview') },
              { id: 'parties', label: t('tabParties') },
              { id: 'documents', label: t('tabDocuments'), count: workspace.documents.length },
              { id: 'hearings', label: t('tabHearings'), count: workspace.hearings.length },
              { id: 'judgments', label: t('tabJudgments'), count: workspace.judgments.length },
              { id: 'appeals', label: t('tabAppeals'), count: workspace.appeals.length },
              { id: 'timeline', label: t('tabTimeline'), count: workspace.timeline.length },
              { id: 'history', label: t('tabHistory'), count: governanceEvents.length },
            ]}
          />
        </div>

        <div className="p-4 sm:p-5">
          {tab === 'overview' && (
            <div className="space-y-5">
              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <DetailRow label={t('court')}>
                  {pick(kase.court_name_so, kase.court_name_en)} ({kase.court_code})
                </DetailRow>
                <DetailRow label={t('caseType')}>{enumLabel('caseType', kase.case_type)}</DetailRow>
                <DetailRow label={t('filingDate')}>{formatDateOnly(kase.filing_date)}</DetailRow>
                <DetailRow label={t('judgeAssigned')}>
                  {pick(kase.assigned_judge_name_so, kase.assigned_judge_name_en) ?? '—'}
                </DetailRow>
                <DetailRow label={t('summary')}>{pick(kase.summary_so, kase.summary_en)}</DetailRow>
                {kase.legal_notes && <DetailRow label={t('legalNotes')}>{kase.legal_notes}</DetailRow>}
              </dl>

              <section>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">{t('closureHistory')}</h3>
                {workspace.closures.length === 0 ? (
                  <EmptyState message={t('notClosedYet')} />
                ) : (
                  <ul className="space-y-2">
                    {workspace.closures.map((c) => (
                      <li key={c.id} className="rounded-lg border border-slate-200 px-3 py-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <StatusBadge value={c.closure_type} label={enumLabel('closureType', c.closure_type)} />
                          <span className="text-[11px] text-slate-500">{formatDateTime(c.closed_at)}</span>
                        </div>
                        <p className="mt-1 text-xs text-slate-700">{pick(c.reason_so, c.reason_en)}</p>
                        <p className="text-[11px] text-slate-500">
                          {t('closedBy')}: {pick(c.closed_by_name_so, c.closed_by_name_en)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}

          {tab === 'parties' && (
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <DetailRow label={t('plaintiff')}>{kase.plaintiff_or_claimant_demo}</DetailRow>
              <DetailRow label={t('defendant')}>{kase.defendant_or_respondent_demo}</DetailRow>
              <DetailRow label={t('assignedJudge')}>
                {pick(kase.assigned_judge_name_so, kase.assigned_judge_name_en) ?? '—'}
              </DetailRow>
              <DetailRow label={t('confidentiality')}>
                <StatusBadge value={kase.confidentiality_level} label={enumLabel('confidentiality', kase.confidentiality_level)} />
              </DetailRow>
            </dl>
          )}

          {tab === 'documents' && (
            <div>
              {workspace.documents.length === 0 ? (
                <EmptyState message={t('noDocumentsYet')} />
              ) : (
                <ul className="space-y-2">
                  {workspace.documents.map((doc) => (
                    <li key={doc.id} className="rounded-lg border border-slate-200 px-3 py-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900">{pick(doc.title_so, doc.title_en)}</p>
                          <p className="text-[11px] text-slate-500">
                            {enumLabel('confidentiality', doc.confidentiality_level)} · {doc.original_filename} ·{' '}
                            {(doc.file_size_bytes / 1024).toFixed(1)} KB · {formatDateTime(doc.created_at)}
                          </p>
                          <p className="mt-1 break-all font-mono text-[10px] text-slate-400">SHA-256: {doc.sha256_hash}</p>
                          {verifyState[doc.id] && (
                            <p className={`mt-1 text-[11px] font-semibold ${verifyState[doc.id] === 'valid' ? 'text-emerald-700' : 'text-red-700'}`}>
                              {verifyState[doc.id] === 'valid' ? t('integrityMatch') : t('integrityMismatch')}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {canVerify && (
                            <GhostButton type="button" onClick={() => void verifyDoc(doc.id)}>
                              <ShieldCheck className="h-4 w-4" /> {t('verifyIntegrity')}
                            </GhostButton>
                          )}
                          {canDownload && (
                            <GhostButton
                              type="button"
                              onClick={() =>
                                void api
                                  .downloadDocument(doc.id, doc.original_filename)
                                  .catch((e) => toast.push('error', e instanceof Error ? e.message : t('errorOccurred')))
                              }
                            >
                              <Download className="h-4 w-4" /> {t('download')}
                            </GhostButton>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {canUpload && !isClosed && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitUpload();
                  }}
                  className="mt-4 rounded-lg border border-slate-200 p-3"
                >
                  <h4 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <Upload className="h-4 w-4" /> {t('uploadDocument')}
                  </h4>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label={`${t('caseTitle')} (SO)`}>
                      <TextInput value={uploadForm.title_so} onChange={(e) => setUploadForm({ ...uploadForm, title_so: e.target.value })} />
                    </Field>
                    <Field label={`${t('caseTitle')} (EN)`}>
                      <TextInput value={uploadForm.title_en} onChange={(e) => setUploadForm({ ...uploadForm, title_en: e.target.value })} />
                    </Field>
                    <Field label={t('entity')}>
                      <SelectInput
                        value={uploadForm.document_type}
                        onChange={(e) => setUploadForm({ ...uploadForm, document_type: e.target.value })}
                      >
                        {['case_filing', 'evidence_record', 'hearing_minutes', 'judgment_order', 'appeal_submission', 'other'].map((d) => (
                          <option key={d} value={d}>
                            {d.replaceAll('_', ' ')}
                          </option>
                        ))}
                      </SelectInput>
                    </Field>
                    <Field label={t('uploadDocument')} required hint="PDF, DOCX, TXT, images · max 10 MB">
                      <input
                        type="file"
                        onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                        className="block w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                        accept=".pdf,.txt,.csv,.doc,.docx,.jpg,.jpeg,.png,.tif,.tiff,.webp,.xls,.xlsx,.zip"
                      />
                    </Field>
                  </div>
                  {uploadError && <p className="mt-2 text-xs font-semibold text-red-700">{uploadError}</p>}
                  <div className="mt-3 flex justify-end">
                    <GhostButton type="submit" disabled={uploadBusy}>
                      <Upload className="h-4 w-4" /> {t('upload')}
                    </GhostButton>
                  </div>
                </form>
              )}

              {canManageConf && (
                <section className="mt-4 rounded-lg border border-slate-200 p-3">
                  <h4 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <KeyRound className="h-4 w-4" /> {t('grantCaseAccess')}
                  </h4>
                  <ul className="mb-3 space-y-2">
                    {workspace.confidentialAccess.filter((g) => !g.revoked_at).length === 0 && (
                      <li className="text-xs text-slate-500">{t('noRecords')}</li>
                    )}
                    {workspace.confidentialAccess
                      .filter((g) => !g.revoked_at)
                      .map((g) => (
                        <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 px-2 py-1.5 text-xs">
                          <span>
                            <span className="font-semibold text-navy-900">{pick(g.user_full_name_so, g.user_full_name_en)}</span> ·{' '}
                            {ROLE_DEFINITIONS[g.user_role as keyof typeof ROLE_DEFINITIONS]
                              ? pick(
                                  ROLE_DEFINITIONS[g.user_role as keyof typeof ROLE_DEFINITIONS].label_so,
                                  ROLE_DEFINITIONS[g.user_role as keyof typeof ROLE_DEFINITIONS].label_en
                                )
                              : g.user_role}{' '}
                            · “{g.reason}”
                          </span>
                          <GhostButton type="button" onClick={() => void revokeGrant(g.user_id)}>
                            <Trash2 className="h-3.5 w-3.5" /> {t('cancel')}
                          </GhostButton>
                        </li>
                      ))}
                  </ul>
                  {users.length > 0 ? (
                    <>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <Field label={t('role')}>
                          <SelectInput value={grantUserId} onChange={(e) => setGrantUserId(e.target.value)}>
                            <option value="">{t('selectPlaceholder')}</option>
                            {users.map((u) => (
                              <option key={u.id} value={u.id}>
                                {pick(u.full_name_so, u.full_name_en)} (@{u.username})
                              </option>
                            ))}
                          </SelectInput>
                        </Field>
                        <Field label={t('returnReason')} required>
                          <TextInput value={grantReason} onChange={(e) => setGrantReason(e.target.value)} />
                        </Field>
                      </div>
                      {grantError && <p className="mt-2 text-xs font-semibold text-red-700">{grantError}</p>}
                      <div className="mt-3 flex justify-end">
                        <GhostButton type="button" onClick={() => void submitGrant()} disabled={grantBusy}>
                          <KeyRound className="h-4 w-4" /> {t('grantCaseAccess')}
                        </GhostButton>
                      </div>
                    </>
                  ) : (
                    <p className="text-[11px] text-slate-500">{t('noPermissionForAction')}</p>
                  )}
                </section>
              )}
            </div>
          )}

          {tab === 'hearings' && (
            <div className="overflow-x-auto">
              {workspace.hearings.length === 0 ? (
                <EmptyState message={t('noHearingsYet')} />
              ) : (
                <table className="w-full text-left text-sm">
                  <thead className="bg-navy-50 text-navy-900">
                    <tr>
                      <th className="px-3 py-2 text-xs font-semibold uppercase">{t('hearingCode')}</th>
                      <th className="px-3 py-2 text-xs font-semibold uppercase">{t('date')}</th>
                      <th className="px-3 py-2 text-xs font-semibold uppercase">{t('courtroom')}</th>
                      <th className="px-3 py-2 text-xs font-semibold uppercase">{t('judgeAssigned')}</th>
                      <th className="px-3 py-2 text-xs font-semibold uppercase">{t('status')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {workspace.hearings.map((h) => (
                      <tr key={h.id} className="border-b border-slate-100">
                        <td className="px-3 py-2 font-mono text-xs font-semibold">{h.hearing_code}</td>
                        <td className="px-3 py-2 text-xs text-slate-600">
                          {formatDateOnly(h.scheduled_date)}
                          <span className="block text-[11px] text-slate-500">
                            {h.scheduled_time?.slice(0, 5)}–{h.scheduled_end_time}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-xs">{h.courtroom}</td>
                        <td className="px-3 py-2 text-xs">{pick(h.presiding_judge_name_so, h.presiding_judge_name_en)}</td>
                        <td className="px-3 py-2">
                          <StatusBadge value={h.status} label={enumLabel('hearingStatus', h.status)} />
                          {h.adjournment_reason && <span className="mt-1 block text-[11px] italic text-amber-700">{h.adjournment_reason}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {tab === 'judgments' && (
            <div className="space-y-2">
              {workspace.judgments.length === 0 ? (
                <EmptyState message={t('noJudgmentsYet')} />
              ) : (
                workspace.judgments.map((j) => (
                  <div key={j.id} className="rounded-lg border border-slate-200 px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-mono text-xs font-bold text-navy-900">{j.judgment_number}</p>
                      <StatusBadge value={j.status} label={enumLabel('judgmentStatus', j.status)} />
                    </div>
                    <p className="mt-1 text-sm font-medium text-slate-800">{pick(j.title_so, j.title_en)}</p>
                    <p className="text-[11px] text-slate-500">
                      {t('judgmentAuthor')}: {j.recorded_by_name ?? '—'} · {formatDateTime(j.created_at)}
                    </p>
                    {j.approved_by_name && (
                      <p className="text-[11px] text-emerald-700">
                        {t('approvedBy')}: {j.approved_by_name} · {formatDateTime(j.approved_at)}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'appeals' && (
            <div className="space-y-2">
              {workspace.appeals.length === 0 ? (
                <EmptyState message={t('noAppealsYet')} />
              ) : (
                workspace.appeals.map((a) => (
                  <div key={a.id} className="rounded-lg border border-slate-200 px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-mono text-xs font-bold text-navy-900">{a.appeal_number}</p>
                      <StatusBadge value={a.status} label={enumLabel('appealStatus', a.status)} />
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      {pick(a.originating_court_name_so, a.originating_court_name_en)} →{' '}
                      {pick(a.appellate_court_name_so, a.appellate_court_name_en)}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {t('appealedJudgment')}: {a.appealed_judgment_number} · {formatDateOnly(a.filed_date)}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'timeline' && (
            <div>
              {workspace.timeline.length === 0 ? (
                <EmptyState message={t('noTimeline')} />
              ) : (
                <ol className="relative space-y-4 border-l border-slate-200 pl-5">
                  {workspace.timeline.map((event) => (
                    <li key={event.id} className="relative">
                      <span className="absolute -left-[27px] flex h-5 w-5 items-center justify-center rounded-full border border-slate-200 bg-white">
                        {timelineIcon(event.kind)}
                      </span>
                      <p className="text-sm font-semibold text-navy-900">{pick(event.title_so, event.title_en)}</p>
                      <p className="text-[11px] text-slate-500">
                        {formatDateTime(event.occurred_at)}
                        {event.actor_name_en || event.actor_name_so
                          ? ` · ${pick(event.actor_name_so, event.actor_name_en)}`
                          : ''}
                        {event.actor_role
                          ? ` · ${pick(
                              ROLE_DEFINITIONS[event.actor_role as keyof typeof ROLE_DEFINITIONS]?.label_so ?? String(event.actor_role),
                              ROLE_DEFINITIONS[event.actor_role as keyof typeof ROLE_DEFINITIONS]?.label_en ?? String(event.actor_role)
                            )}`
                          : ''}
                      </p>
                      {Object.keys(event.details ?? {}).length > 0 && (
                        <p className="mt-1 break-words rounded bg-slate-50 px-2 py-1 text-[11px] text-slate-600">
                          {Object.entries(event.details)
                            .filter(([, v]) => v !== null && v !== '' && v !== undefined)
                            .map(([k, v]) => `${k.replaceAll('_', ' ')}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
                            .join(' · ')}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}

          {tab === 'history' && (
            <div className="space-y-4">
              <p className="text-xs text-slate-500">
                {lang === 'so'
                  ? 'Taariikhda go\'aannada maamulka: dib-u-eegis, xilsaaris, xidhitaan, ansixin go\'aan iyo gudbin racfaan.'
                  : 'Governance history: registrar reviews, judicial assignments, closures, judgment approvals and appeal transfers.'}
              </p>
              {governanceEvents.length === 0 ? (
                <EmptyState message={t('noRecords')} />
              ) : (
                <ul className="space-y-2">
                  {governanceEvents
                    .slice()
                    .reverse()
                    .map((event) => (
                      <li key={`hist-${event.id}`} className="rounded-lg border border-slate-200 px-3 py-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="flex items-center gap-2 text-sm font-semibold text-navy-900">
                            {timelineIcon(event.kind)} {pick(event.title_so, event.title_en)}
                          </p>
                          <span className="text-[11px] text-slate-500">{formatDateTime(event.occurred_at)}</span>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {t('actor')}: {pick(event.actor_name_so, event.actor_name_en) ?? '—'}
                          {event.actor_role
                            ? ` · ${pick(
                                ROLE_DEFINITIONS[event.actor_role as keyof typeof ROLE_DEFINITIONS]?.label_so ?? String(event.actor_role),
                                ROLE_DEFINITIONS[event.actor_role as keyof typeof ROLE_DEFINITIONS]?.label_en ?? String(event.actor_role)
                              )}`
                            : ''}
                        </p>
                        {typeof event.details?.reason === 'string' && (
                          <p className="mt-1 text-xs text-slate-700">“{event.details.reason}”</p>
                        )}
                        {typeof event.details?.notes === 'string' && (
                          <p className="mt-1 text-xs text-slate-700">“{event.details.notes}”</p>
                        )}
                      </li>
                    ))}
                </ul>
              )}

              <section>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">{t('assignmentHistory')}</h3>
                {workspace.assignments.length === 0 ? (
                  <EmptyState message={t('noRecords')} />
                ) : (
                  <ul className="space-y-2">
                    {workspace.assignments.map((a) => (
                      <li key={a.id} className="rounded-lg border border-slate-200 px-3 py-2 text-xs">
                        <span className="font-semibold text-navy-900">{pick(a.judge_name_so, a.judge_name_en)}</span> ·{' '}
                        {enumLabel('assignmentType', a.assignment_type)} · {formatDateTime(a.assigned_at)} ·{' '}
                        {t('assignedBy')}: {pick(a.assigned_by_name_so, a.assigned_by_name_en)}
                        {a.reason && <span className="block text-slate-600">“{a.reason}”</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">{t('reviewHistory')}</h3>
                {workspace.reviews.length === 0 ? (
                  <EmptyState message={t('noRecords')} />
                ) : (
                  <ul className="space-y-2">
                    {workspace.reviews.map((r) => (
                      <li key={r.id} className="rounded-lg border border-slate-200 px-3 py-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <StatusBadge value={r.decision} label={enumLabel('reviewDecision', r.decision)} />
                          <span className="text-slate-500">{formatDateTime(r.decided_at)}</span>
                        </div>
                        <p className="mt-1 text-slate-600">
                          {t('reviewedBy')}: {pick(r.decided_by_name_so, r.decided_by_name_en)}
                        </p>
                        {r.reason && <p className="text-slate-700">“{r.reason}”</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}
        </div>
      </Card>

      {/* close case */}
      <Modal open={closeOpen} onClose={() => setCloseOpen(false)} title={t('closeCase')} subtitle={`${kase.case_number}`} wide>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setClosureError(null);
            if (closureForm.reason_so.trim().length < 10 || closureForm.reason_en.trim().length < 10) {
              setClosureError(t('reasonTooShort'));
              return;
            }
            setCloseConfirm(true);
          }}
          className="space-y-4"
        >
          <AlertBox kind="warning">
            {t('unauthorizedClosure')} — {t('actionIrreversible')}
          </AlertBox>
          <Field label={t('closureType')} required>
            <SelectInput value={closureForm.closure_type} onChange={(e) => setClosureForm({ ...closureForm, closure_type: e.target.value })}>
              {CLOSURE_TYPES.map((c) => (
                <option key={c} value={c}>
                  {enumLabel('closureType', c)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('closureReasonSo')} required hint={t('workflowReasonNote')}>
            <TextArea
              value={closureForm.reason_so}
              onChange={(e) => setClosureForm({ ...closureForm, reason_so: e.target.value })}
              rows={3}
              required
            />
          </Field>
          <Field label={t('closureReasonEn')} required>
            <TextArea
              value={closureForm.reason_en}
              onChange={(e) => setClosureForm({ ...closureForm, reason_en: e.target.value })}
              rows={3}
              required
            />
          </Field>
          {closureError && <AlertBox kind="error">{closureError}</AlertBox>}
          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <GhostButton type="button" onClick={() => setCloseOpen(false)}>
              {t('cancel')}
            </GhostButton>
            <GoldButton type="submit">
              <XCircle className="h-4 w-4" /> {t('closeCase')}
            </GoldButton>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={closeConfirm}
        title={t('confirmCloseTitle')}
        message={`${t('actionIrreversible')} ${t('workflowReasonNote')}`}
        confirmLabel={t('confirm')}
        busy={busy}
        destructive
        onConfirm={() => void submitClosure()}
        onClose={() => setCloseConfirm(false)}
      >
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
          {kase.case_number} · {pick(kase.title_so, kase.title_en)}
        </p>
      </ConfirmDialog>

      {user && canClose && !isClosed && (
        <p className="mt-4 text-[11px] text-slate-500">
          {lang === 'so'
            ? 'Xidhitaanku waxaa lagu diiwaangelinayaa magacaaga iyo Diiwaanka Hubinta.'
            : 'Closure is recorded under your name and written to the immutable audit log.'}
        </p>
      )}
    </div>
  );
}
