import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ClipboardCheck, Eye, FileText, RefreshCw, RotateCcw, Search } from 'lucide-react';
import type { CaseDetailBundle, CaseReview, CaseReviewQueueItem, CourtCase } from '@rcms/shared';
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
  PrimaryButton,
  Spinner,
  StatTile,
  StatusBadge,
  Tabs,
  TextArea,
  TextInput,
  useToasts,
} from '../components/ui.js';

type QueueTab = 'awaiting' | 'returned';

export default function RegistrarReviewPage() {
  const { t, lang, pick, enumLabel } = useLang();
  const { can } = useAuth();
  const toast = useToasts();

  const [items, setItems] = useState<CaseReviewQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<QueueTab>('awaiting');
  const [search, setSearch] = useState('');

  const [selected, setSelected] = useState<CaseReviewQueueItem | null>(null);
  const [workspace, setWorkspace] = useState<CaseDetailBundle | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [reviewHistory, setReviewHistory] = useState<CaseReview[]>([]);

  const [acceptOpen, setAcceptOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnReason, setReturnReason] = useState('');
  const [returnError, setReturnError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canReview = can('cases:update');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.reviewQueue();
      setItems(res.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const openReview = async (item: CaseReviewQueueItem) => {
    setSelected(item);
    setWorkspace(null);
    setReviewHistory([]);
    setWorkspaceLoading(true);
    try {
      const [bundle, reviews] = await Promise.all([api.caseWorkspace(item.case.id), api.caseReviews(item.case.id)]);
      setWorkspace(bundle);
      setReviewHistory(reviews.reviews);
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : t('errorOccurred'));
      setSelected(null);
    } finally {
      setWorkspaceLoading(false);
    }
  };

  const refreshSelected = async (caseId: string) => {
    const bundle = await api.caseWorkspace(caseId);
    setWorkspace(bundle);
    const reviews = await api.caseReviews(caseId);
    setReviewHistory(reviews.reviews);
  };

  const submitAccept = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      await api.reviewCase(selected.case.id, { decision: 'accepted' });
      toast.push('success', t('caseAcceptedMessage'));
      setAcceptOpen(false);
      setSelected(null);
      setWorkspace(null);
      await load();
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const submitReturn = async () => {
    if (!selected) return;
    const reason = returnReason.trim();
    if (reason.length < 10) {
      setReturnError(t('reasonTooShort'));
      return;
    }
    setReturnError(null);
    setBusy(true);
    try {
      const res = await api.reviewCase(selected.case.id, { decision: 'returned_for_correction', reason });
      toast.push('success', t('caseReturnedMessage'));
      setReturnOpen(false);
      setReturnReason('');
      await load();
      await refreshSelected(res.case.id);
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const filtered = useMemo(() => {
    const byTab =
      tab === 'awaiting'
        ? items.filter((i) => !i.latest_review)
        : items.filter((i) => i.latest_review?.decision === 'returned_for_correction');
    const q = search.trim().toLowerCase();
    if (!q) return byTab;
    return byTab.filter((i) =>
      [i.case.case_number, i.case.title_so, i.case.title_en, i.case.plaintiff_or_claimant_demo, i.case.defendant_or_respondent_demo]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [items, tab, search]);

  const pendingCount = items.filter((i) => !i.latest_review).length;
  const returnedCount = items.filter((i) => i.latest_review?.decision === 'returned_for_correction').length;

  return (
    <div>
      <PageHeader
        title={t('registrarReviewTitle')}
        subtitle={t('registrarReviewSubtitle')}
        actions={
          <GhostButton type="button" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> {t('refresh')}
          </GhostButton>
        }
      />

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile label={t('awaitingReviewTab')} value={pendingCount} />
        <StatTile label={t('returnedTab')} value={returnedCount} accent={returnedCount > 0 ? 'amber' : 'navy'} />
        <StatTile label={t('reviewHistory')} value={items.reduce((acc, i) => acc + i.review_count, 0)} accent="gold" />
      </div>

      <AlertBox kind="info">
        <p>{t('reviewQueueNotice')}</p>
        <p className="mt-1 text-xs opacity-90">{t('workflowReasonNote')}</p>
      </AlertBox>

      <Card className="mt-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 pt-3">
          <Tabs<QueueTab>
            active={tab}
            onChange={setTab}
            tabs={[
              { id: 'awaiting', label: t('awaitingReviewTab'), count: pendingCount, icon: <ClipboardCheck className="h-4 w-4" /> },
              { id: 'returned', label: t('returnedTab'), count: returnedCount, icon: <RotateCcw className="h-4 w-4" /> },
            ]}
          />
          <div className="relative mb-2 w-full max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <TextInput
              className="pl-9"
              placeholder={t('search')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={t('search')}
            />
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
            <EmptyState message={tab === 'awaiting' ? t('noPendingReviews') : t('returnedTab')} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-navy-50 text-navy-900">
                <tr>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('caseNumber')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('caseTitle')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('court')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('submittedBy')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('tabDocuments')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('status')}</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide">{t('actions')}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr key={item.case.id} className="border-b border-slate-100 align-top hover:bg-slate-50">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-bold text-navy-900">{item.case.case_number}</td>
                    <td className="max-w-[280px] px-4 py-3">
                      <span className="block truncate text-sm font-medium text-slate-800">{pick(item.case.title_so, item.case.title_en)}</span>
                      <span className="block text-[11px] text-slate-500">{enumLabel('caseType', item.case.case_type)}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {pick(item.case.court_name_so, item.case.court_name_en)}
                      <span className="block text-[11px] text-slate-400">{item.case.court_code}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {pick(item.submitted_by_name_so, item.submitted_by_name_en) ?? '—'}
                      <span className="block text-[11px] text-slate-400">{formatDateOnly(item.case.filing_date)}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      <span className="inline-flex items-center gap-1">
                        <FileText className="h-3.5 w-3.5" /> {item.documents_count}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {item.latest_review?.decision === 'returned_for_correction' ? (
                        <StatusBadge value="returned_for_correction" label={t('returnedTab')} />
                      ) : (
                        <StatusBadge value={item.case.status} label={enumLabel('caseStatus', item.case.status)} />
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <GhostButton type="button" onClick={() => void openReview(item)}>
                        <Eye className="h-4 w-4" /> {t('viewDetails')}
                      </GhostButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(selected)}
        onClose={() => {
          setSelected(null);
          setWorkspace(null);
          setAcceptOpen(false);
          setReturnOpen(false);
        }}
        title={selected ? `${selected.case.case_number} — ${t('registrarReviewTitle')}` : t('registrarReviewTitle')}
        subtitle={selected ? pick(selected.case.title_so, selected.case.title_en) : undefined}
        wide
      >
        {workspaceLoading || !workspace || !selected ? (
          <Spinner label={t('loadingDetails')} />
        ) : (
          <div className="space-y-5">
            {workspace.case.confidentiality_level !== 'public_record' && (
              <AlertBox kind="warning">{t('unauthorizedConfidentialAlert')}</AlertBox>
            )}

            <section>
              <h3 className="mb-2 flex items-center gap-2 font-display text-sm font-bold uppercase tracking-wide text-navy-900">
                <ClipboardCheck className="h-4 w-4 text-gold-500" /> {t('tabOverview')}
              </h3>
              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <DetailRow label={t('court')}>{pick(workspace.case.court_name_so, workspace.case.court_name_en)} ({workspace.case.court_code})</DetailRow>
                <DetailRow label={t('caseType')}>{enumLabel('caseType', workspace.case.case_type)}</DetailRow>
                <DetailRow label={t('filingDate')}>{formatDateOnly(workspace.case.filing_date)}</DetailRow>
                <DetailRow label={t('status')}>
                  <StatusBadge value={workspace.case.status} label={enumLabel('caseStatus', workspace.case.status)} />
                </DetailRow>
                <DetailRow label={t('confidentiality')}>
                  <StatusBadge
                    value={workspace.case.confidentiality_level}
                    label={enumLabel('confidentiality', workspace.case.confidentiality_level)}
                  />
                </DetailRow>
                <DetailRow label={t('assignedJudge')}>
                  {pick(workspace.case.assigned_judge_name_so, workspace.case.assigned_judge_name_en) ?? '—'}
                </DetailRow>
                <DetailRow label={t('summary')}>{pick(workspace.case.summary_so, workspace.case.summary_en)}</DetailRow>
                {workspace.case.legal_notes && <DetailRow label={t('legalNotes')}>{workspace.case.legal_notes}</DetailRow>}
              </dl>
            </section>

            <section>
              <h3 className="mb-2 flex items-center gap-2 font-display text-sm font-bold uppercase tracking-wide text-navy-900">
                <FileText className="h-4 w-4 text-gold-500" /> {t('tabParties')}
              </h3>
              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <DetailRow label={t('plaintiff')}>{workspace.case.plaintiff_or_claimant_demo}</DetailRow>
                <DetailRow label={t('defendant')}>{workspace.case.defendant_or_respondent_demo}</DetailRow>
              </dl>
            </section>

            <section>
              <h3 className="mb-2 flex items-center gap-2 font-display text-sm font-bold uppercase tracking-wide text-navy-900">
                <FileText className="h-4 w-4 text-gold-500" /> {t('caseDocuments')} ({workspace.documents.length})
              </h3>
              {workspace.documents.length === 0 ? (
                <EmptyState message={t('noDocumentsYet')} />
              ) : (
                <ul className="space-y-2">
                  {workspace.documents.map((doc) => (
                    <li key={doc.id} className="rounded-lg border border-slate-200 px-3 py-2">
                      <p className="text-sm font-medium text-slate-900">{pick(doc.title_so, doc.title_en)}</p>
                      <p className="text-[11px] text-slate-500">
                        {doc.original_filename} · {(doc.file_size_bytes / 1024).toFixed(1)} KB · {formatDateTime(doc.created_at)}
                      </p>
                      <p className="mt-1 break-all font-mono text-[10px] text-slate-400">SHA-256: {doc.sha256_hash}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h3 className="mb-2 flex items-center gap-2 font-display text-sm font-bold uppercase tracking-wide text-navy-900">
                <RotateCcw className="h-4 w-4 text-gold-500" /> {t('reviewHistory')}
              </h3>
              {reviewHistory.length === 0 ? (
                <EmptyState message={t('noRecords')} />
              ) : (
                <ul className="space-y-2">
                  {reviewHistory.map((review) => (
                    <li key={review.id} className="rounded-lg border border-slate-200 px-3 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <StatusBadge value={review.decision} label={enumLabel('reviewDecision', review.decision)} />
                        <span className="text-[11px] text-slate-500">{formatDateTime(review.decided_at)}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600">
                        {t('reviewedBy')}: {pick(review.decided_by_name_so, review.decided_by_name_en) ?? '—'}
                      </p>
                      {review.reason && <p className="mt-1 text-xs text-slate-700">“{review.reason}”</p>}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {canReview && (
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                <GhostButton
                  type="button"
                  onClick={() => {
                    setReturnError(null);
                    setReturnOpen(true);
                  }}
                >
                  <RotateCcw className="h-4 w-4" /> {t('returnCase')}
                </GhostButton>
                <GoldButton type="button" onClick={() => setAcceptOpen(true)}>
                  <CheckCircle2 className="h-4 w-4" /> {t('acceptCase')}
                </GoldButton>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={acceptOpen}
        title={t('confirmAcceptTitle')}
        message={`${t('confirmActionNotice')} ${selected?.case.case_number ?? ''}`}
        confirmLabel={t('acceptCase')}
        busy={busy}
        onConfirm={() => void submitAccept()}
        onClose={() => setAcceptOpen(false)}
      />

      <Modal open={returnOpen} onClose={() => setReturnOpen(false)} title={t('confirmReturnTitle')} subtitle={selected?.case.case_number}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitReturn();
          }}
          className="space-y-4"
        >
          <AlertBox kind="warning">{t('workflowReasonNote')}</AlertBox>
          <Field label={t('returnReason')} required hint={t('returnReasonHint')}>
            <TextArea
              value={returnReason}
              onChange={(e) => {
                setReturnReason(e.target.value);
                if (returnError) setReturnError(null);
              }}
              rows={4}
              placeholder={lang === 'so' ? 'Sharax sababta kiiska loo celinayo sixitaan...' : 'Explain what must be corrected...'}
              required
            />
          </Field>
          {returnError && <p className="text-xs font-semibold text-red-700">{returnError}</p>}
          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <GhostButton type="button" onClick={() => setReturnOpen(false)}>
              {t('cancel')}
            </GhostButton>
            <PrimaryButton type="submit" disabled={busy || returnReason.trim().length < 10}>
              <RotateCcw className="h-4 w-4" /> {t('returnCase')}
            </PrimaryButton>
          </div>
        </form>
      </Modal>
    </div>
  );
}
