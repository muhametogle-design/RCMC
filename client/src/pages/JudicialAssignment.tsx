import { useCallback, useEffect, useMemo, useState } from 'react';
import { Gavel, History, RefreshCw, UserCheck, Users } from 'lucide-react';
import { ROLE_DEFINITIONS } from '@rcms/shared';
import type { AssignmentQueueItem, CaseAssignment, UserProfile } from '@rcms/shared';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatDateOnly, formatDateTime, useLang } from '../lib/i18n.js';
import {
  AlertBox,
  Card,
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

type AssignmentTab = 'pending' | 'all';

export default function JudicialAssignmentPage() {
  const { t, lang, pick, enumLabel } = useLang();
  const { can } = useAuth();
  const toast = useToasts();

  const [items, setItems] = useState<AssignmentQueueItem[]>([]);
  const [judges, setJudges] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<AssignmentTab>('pending');
  const [search, setSearch] = useState('');

  const [selected, setSelected] = useState<AssignmentQueueItem | null>(null);
  const [history, setHistory] = useState<CaseAssignment[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [judgeId, setJudgeId] = useState('');
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canAssign = can('cases:update');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.assignmentQueue(tab);
      setItems(res.items);
      setJudges(res.judges);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setLoading(false);
    }
  }, [tab, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const openAssign = async (item: AssignmentQueueItem) => {
    setSelected(item);
    setJudgeId(item.case.assigned_judge_id ?? '');
    setReason('');
    setFormError(null);
    setHistory([]);
    setHistoryLoading(true);
    try {
      const res = await api.caseAssignments(item.case.id);
      setHistory(res.assignments);
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setHistoryLoading(false);
    }
  };

  const eligibleJudges = useMemo(() => {
    if (!selected) return [];
    return judges.filter((j) => j.court_id === selected.case.court_id && j.status === 'active');
  }, [judges, selected]);

  const isReassignment = Boolean(selected?.case.assigned_judge_id);

  const submit = async () => {
    if (!selected) return;
    if (!judgeId) {
      setFormError(t('selectCaseFirst'));
      return;
    }
    if (isReassignment && reason.trim().length < 10) {
      setFormError(t('reasonTooShort'));
      return;
    }
    if (judgeId === selected.case.assigned_judge_id) {
      setFormError(t('judgeNotEligible'));
      return;
    }
    setFormError(null);
    setBusy(true);
    try {
      await api.assignCase(selected.case.id, { judge_id: judgeId, reason: reason.trim() || undefined });
      toast.push('success', isReassignment ? t('reassignedSuccess') : t('assignedSuccess'));
      setSelected(null);
      await load();
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((i) =>
      [i.case.case_number, i.case.title_so, i.case.title_en, i.case.assigned_judge_name_so, i.case.assigned_judge_name_en]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [items, search]);

  const awaitingCount = items.filter((i) => !i.case.assigned_judge_id).length;

  return (
    <div>
      <PageHeader
        title={t('assignmentsTitle')}
        subtitle={t('assignmentsSubtitle')}
        actions={
          <GhostButton type="button" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> {t('refresh')}
          </GhostButton>
        }
      />

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile label={t('awaitingAssignmentTab')} value={awaitingCount} accent={awaitingCount > 0 ? 'amber' : 'navy'} />
        <StatTile label={t('allAcceptedCasesTab')} value={items.length} />
        <StatTile label={t('eligibleJudges')} value={judges.length} accent="gold" />
      </div>

      <AlertBox kind="info">
        <p>{t('eligibleJudgesHint')}</p>
        <p className="mt-1 text-xs opacity-90">{t('sameCourtRequired')}</p>
      </AlertBox>

      <Card className="mt-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 pt-3">
          <Tabs<AssignmentTab>
            active={tab}
            onChange={setTab}
            tabs={[
              { id: 'pending', label: t('awaitingAssignmentTab'), icon: <UserCheck className="h-4 w-4" /> },
              { id: 'all', label: t('allAcceptedCasesTab'), icon: <Users className="h-4 w-4" /> },
            ]}
          />
          <div className="mb-2 w-full max-w-xs">
            <TextInput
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
            <EmptyState message={t('assignmentQueueEmpty')} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-navy-50 text-navy-900">
                <tr>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('caseNumber')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('caseTitle')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('court')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('assignedJudge')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('assignmentHistory')}</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide">{t('actions')}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr key={item.case.id} className="border-b border-slate-100 align-top hover:bg-slate-50">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-bold text-navy-900">
                      {item.case.case_number}
                      <span className="mt-1 block">
                        <StatusBadge value={item.case.status} label={enumLabel('caseStatus', item.case.status)} />
                      </span>
                    </td>
                    <td className="max-w-[280px] px-4 py-3">
                      <span className="block truncate text-sm font-medium text-slate-800">{pick(item.case.title_so, item.case.title_en)}</span>
                      <span className="block text-[11px] text-slate-500">
                        {enumLabel('caseType', item.case.case_type)} · {formatDateOnly(item.case.filing_date)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{pick(item.case.court_name_so, item.case.court_name_en)}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {item.case.assigned_judge_id ? (
                        pick(item.case.assigned_judge_name_so, item.case.assigned_judge_name_en)
                      ) : (
                        <span className="font-semibold text-amber-700">{t('awaitingAssignmentTab')}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <History className="h-3.5 w-3.5" /> {item.assignment_count}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canAssign ? (
                        <GhostButton type="button" onClick={() => void openAssign(item)}>
                          <Gavel className="h-4 w-4" /> {item.case.assigned_judge_id ? t('reassignJudge') : t('assignJudge')}
                        </GhostButton>
                      ) : (
                        <span className="text-[11px] text-slate-400">{t('noPermissionForAction')}</span>
                      )}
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
        onClose={() => setSelected(null)}
        title={selected ? `${selected.case.case_number} — ${t('assignJudge')}` : t('assignJudge')}
        subtitle={selected ? pick(selected.case.title_so, selected.case.title_en) : undefined}
        wide
      >
        {selected && (
          <div className="space-y-5">
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <DetailRow label={t('court')}>{pick(selected.case.court_name_so, selected.case.court_name_en)}</DetailRow>
              <DetailRow label={t('caseType')}>{enumLabel('caseType', selected.case.case_type)}</DetailRow>
              <DetailRow label={t('filingDate')}>{formatDateOnly(selected.case.filing_date)}</DetailRow>
              <DetailRow label={t('assignedJudge')}>
                {selected.case.assigned_judge_id
                  ? pick(selected.case.assigned_judge_name_so, selected.case.assigned_judge_name_en)
                  : t('awaitingAssignmentTab')}
              </DetailRow>
            </dl>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
              className="space-y-4"
            >
              <Field label={t('eligibleJudges')} required hint={t('eligibleJudgesHint')}>
                <SelectInput value={judgeId} onChange={(e) => setJudgeId(e.target.value)} required>
                  <option value="">{t('selectPlaceholder')}</option>
                  {eligibleJudges.map((j) => (
                    <option key={j.id} value={j.id}>
                      {pick(j.full_name_so, j.full_name_en)} — {pick(ROLE_DEFINITIONS[j.role].label_so, ROLE_DEFINITIONS[j.role].label_en)}
                    </option>
                  ))}
                </SelectInput>
              </Field>
              {eligibleJudges.length === 0 && <AlertBox kind="warning">{t('noEligibleJudges')}</AlertBox>}

              <Field
                label={t('assignmentReason')}
                required={isReassignment}
                hint={isReassignment ? t('workflowReasonNote') : t('optional')}
              >
                <TextArea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  placeholder={lang === 'so' ? 'Sababta xilsaarista/dib-u-xilsaarista...' : 'Assignment / reassignment reason...'}
                />
              </Field>
              {formError && <p className="text-xs font-semibold text-red-700">{formError}</p>}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                <GhostButton type="button" onClick={() => setSelected(null)}>
                  {t('cancel')}
                </GhostButton>
                <GoldButton type="submit" disabled={busy || eligibleJudges.length === 0}>
                  <Gavel className="h-4 w-4" /> {isReassignment ? t('reassignJudge') : t('assignJudge')}
                </GoldButton>
              </div>
            </form>

            <section>
              <h3 className="mb-2 flex items-center gap-2 font-display text-sm font-bold uppercase tracking-wide text-navy-900">
                <History className="h-4 w-4 text-gold-500" /> {t('assignmentHistory')}
              </h3>
              {historyLoading ? (
                <Spinner />
              ) : history.length === 0 ? (
                <EmptyState message={t('noRecords')} />
              ) : (
                <ul className="space-y-2">
                  {history.map((a) => (
                    <li key={a.id} className="rounded-lg border border-slate-200 px-3 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium text-slate-900">
                          {pick(a.judge_name_so, a.judge_name_en)} — {enumLabel('assignmentType', a.assignment_type)}
                        </span>
                        <span className="text-[11px] text-slate-500">{formatDateTime(a.assigned_at)}</span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {t('assignedBy')}: {pick(a.assigned_by_name_so, a.assigned_by_name_en)}
                      </p>
                      {a.reason && <p className="mt-1 text-xs text-slate-700">“{a.reason}”</p>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </Modal>
    </div>
  );
}
