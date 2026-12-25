import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Clock, Pencil, Plus, RefreshCw, Trash2, Users } from 'lucide-react';
import type { CourtCase, Hearing, HearingAttendanceEntry, UserProfile } from '@rcms/shared';
import { api, type ScheduleConflictItem } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatDateOnly, formatDateTime, useLang } from '../lib/i18n.js';
import {
  AlertBox,
  Card,
  DetailRow,
  EmptyState,
  ErrorAlert,
  Field,
  FormActions,
  GhostButton,
  GoldButton,
  Modal,
  PageHeader,
  PrimaryButton,
  SelectInput,
  Spinner,
  StatusBadge,
  Tabs,
  TextArea,
  TextInput,
  useToasts,
} from '../components/ui.js';

type HearingTab = 'upcoming' | 'past';

interface ScheduleForm {
  case_id: string;
  courtroom: string;
  presiding_judge_id: string;
  scheduled_date: string;
  start_time: string;
  end_time: string;
  hearing_type: string;
}

const today = () => new Date().toISOString().slice(0, 10);

const minutesBetween = (start: string, end: string): number => {
  if (!start || !end) return 0;
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  return eh * 60 + em - (sh * 60 + sm);
};

const addMinutes = (start: string, minutes: number): string => {
  const [h, m] = start.split(':').map(Number);
  const total = (h || 0) * 60 + (m || 0) + minutes;
  return `${String(Math.floor((total % 1440) / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

const DEFAULT_ATTENDANCE: HearingAttendanceEntry[] = [
  { role: 'claimant', name: '', present: true },
  { role: 'respondent', name: '', present: true },
  { role: 'witness', name: '', present: false },
];

export default function HearingsPage() {
  const { t, lang, pick, enumLabel } = useLang();
  const { can } = useAuth();
  const toast = useToasts();

  const [hearings, setHearings] = useState<Hearing[]>([]);
  const [cases, setCases] = useState<CourtCase[]>([]);
  const [judges, setJudges] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<HearingTab>('upcoming');
  const [search, setSearch] = useState('');

  // schedule modal
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [form, setForm] = useState<ScheduleForm>({
    case_id: '',
    courtroom: 'Qolka 1A',
    presiding_judge_id: '',
    scheduled_date: today(),
    start_time: '09:30',
    end_time: '10:30',
    hearing_type: 'first_hearing',
  });
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<{ courtroom: ScheduleConflictItem[]; judge: ScheduleConflictItem[] } | null>(null);
  const [conflictBusy, setConflictBusy] = useState(false);
  const [busy, setBusy] = useState(false);

  // outcome modal
  const [outcomeOpen, setOutcomeOpen] = useState(false);
  const [activeHearing, setActiveHearing] = useState<Hearing | null>(null);
  const [outcomeStatus, setOutcomeStatus] = useState<'completed' | 'adjourned' | 'cancelled'>('completed');
  const [attendance, setAttendance] = useState<HearingAttendanceEntry[]>(DEFAULT_ATTENDANCE);
  const [outcomeNotes, setOutcomeNotes] = useState('');
  const [minutes, setMinutes] = useState('');
  const [adjournmentReason, setAdjournmentReason] = useState('');
  const [outcomeError, setOutcomeError] = useState<string | null>(null);
  const [scheduleNext, setScheduleNext] = useState(false);
  const [nextForm, setNextForm] = useState({
    scheduled_date: today(),
    start_time: '09:30',
    end_time: '10:30',
    courtroom: '',
    presiding_judge_id: '',
    hearing_type: 'case_management',
  });
  const [nextConflicts, setNextConflicts] = useState<{ courtroom: ScheduleConflictItem[]; judge: ScheduleConflictItem[] } | null>(null);

  const canSchedule = can('hearings:schedule');
  const canRecord = can('hearings:record_minutes');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [hearingsRes, casesRes, judgesRes] = await Promise.all([
        api.hearings(),
        api.cases('?limit=200'),
        api.judicialOfficers().catch(() => ({ users: [] as UserProfile[] })),
      ]);
      setHearings(hearingsRes.hearings);
      setCases(casesRes.cases);
      setJudges(judgesRes.users);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const schedulableCases = useMemo(
    () => cases.filter((c) => !['registered', 'closed', 'archived'].includes(c.status)),
    [cases]
  );

  const selectedCase = useMemo(() => cases.find((c) => c.id === form.case_id) ?? null, [cases, form.case_id]);

  const duration = minutesBetween(form.start_time, form.end_time);
  const durationValid = duration >= 15 && duration <= 480;

  // Live conflict preview for the scheduling form
  useEffect(() => {
    if (!scheduleOpen || !selectedCase || !form.courtroom.trim() || !form.scheduled_date || !durationValid) {
      setConflicts(null);
      return;
    }
    const timer = setTimeout(async () => {
      setConflictBusy(true);
      try {
        const qs = new URLSearchParams({
          court_id: selectedCase.court_id,
          courtroom: form.courtroom.trim(),
          scheduled_date: form.scheduled_date,
          scheduled_time: form.start_time,
          duration_minutes: String(duration),
        });
        if (form.presiding_judge_id) qs.set('presiding_judge_id', form.presiding_judge_id);
        const res = await api.hearingConflicts(qs.toString());
        setConflicts(res.conflicts);
      } catch {
        setConflicts(null);
      } finally {
        setConflictBusy(false);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [scheduleOpen, selectedCase, form.courtroom, form.scheduled_date, form.start_time, form.presiding_judge_id, duration, durationValid]);

  const nextDuration = minutesBetween(nextForm.start_time, nextForm.end_time);
  const nextDurationValid = nextDuration >= 15 && nextDuration <= 480;

  useEffect(() => {
    if (!outcomeOpen || !scheduleNext || !activeHearing || !nextForm.courtroom.trim() || !nextDurationValid) {
      setNextConflicts(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const qs = new URLSearchParams({
          court_id: activeHearing.court_id,
          courtroom: nextForm.courtroom.trim(),
          scheduled_date: nextForm.scheduled_date,
          scheduled_time: nextForm.start_time,
          duration_minutes: String(nextDuration),
        });
        if (nextForm.presiding_judge_id) qs.set('presiding_judge_id', nextForm.presiding_judge_id);
        const res = await api.hearingConflicts(qs.toString());
        setNextConflicts(res.conflicts);
      } catch {
        setNextConflicts(null);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [outcomeOpen, scheduleNext, activeHearing, nextForm, nextDuration, nextDurationValid]);

  const hasConflict = Boolean(conflicts && (conflicts.courtroom.length > 0 || conflicts.judge.length > 0));
  const hasNextConflict = Boolean(nextConflicts && (nextConflicts.courtroom.length > 0 || nextConflicts.judge.length > 0));

  const openSchedule = () => {
    const firstCase = schedulableCases[0] ?? null;
    const courtJudges = firstCase ? judges.filter((j) => j.court_id === firstCase.court_id) : judges;
    setForm({
      case_id: firstCase?.id ?? '',
      courtroom: 'Qolka 1A',
      presiding_judge_id: courtJudges[0]?.id ?? '',
      scheduled_date: today(),
      start_time: '09:30',
      end_time: '10:30',
      hearing_type: 'first_hearing',
    });
    setScheduleError(null);
    setConflicts(null);
    setScheduleOpen(true);
  };

  const openOutcome = (hearing: Hearing) => {
    setActiveHearing(hearing);
    setOutcomeStatus(hearing.status === 'scheduled' ? 'completed' : (hearing.status as 'completed' | 'adjourned' | 'cancelled'));
    setAttendance(
      hearing.attendance && hearing.attendance.length
        ? hearing.attendance
        : DEFAULT_ATTENDANCE.map((entry) => {
            if (entry.role === 'claimant') return { ...entry, name: hearing.case_number ?? '' };
            return entry;
          })
    );
    setOutcomeNotes(hearing.outcome_notes ?? '');
    setMinutes(hearing.procedural_minutes ?? '');
    setAdjournmentReason(hearing.adjournment_reason ?? '');
    setOutcomeError(null);
    setScheduleNext(false);
    setNextForm({
      scheduled_date: today(),
      start_time: hearing.scheduled_end_time ?? '09:30',
      end_time: addMinutes(hearing.scheduled_end_time ?? '09:30', 60),
      courtroom: hearing.courtroom,
      presiding_judge_id: hearing.presiding_judge_id,
      hearing_type: 'case_management',
    });
    setNextConflicts(null);
    setOutcomeOpen(true);
  };

  const submitSchedule = async () => {
    if (!selectedCase) {
      setScheduleError(t('selectCaseFirst'));
      return;
    }
    if (!durationValid) {
      setScheduleError(t('endTimeAfterStartError'));
      return;
    }
    if (!form.presiding_judge_id) {
      setScheduleError(lang === 'so' ? 'Dooro garsooraha fadhiga.' : 'Select the presiding judge.');
      return;
    }
    if (hasConflict) {
      setScheduleError(t('conflictDetected'));
      return;
    }
    setBusy(true);
    setScheduleError(null);
    try {
      await api.createHearing({
        case_id: form.case_id,
        courtroom: form.courtroom.trim(),
        presiding_judge_id: form.presiding_judge_id,
        scheduled_date: form.scheduled_date,
        scheduled_time: form.start_time,
        duration_minutes: duration,
        hearing_type: form.hearing_type,
      });
      toast.push('success', t('savedSuccessfully'));
      setScheduleOpen(false);
      await load();
    } catch (e) {
      setScheduleError(e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const submitOutcome = async () => {
    if (!activeHearing) return;
    if (outcomeStatus === 'adjourned' && adjournmentReason.trim().length < 10) {
      setOutcomeError(t('adjournmentReasonRequired'));
      return;
    }
    if (scheduleNext && !nextDurationValid) {
      setOutcomeError(t('endTimeAfterStartError'));
      return;
    }
    if (scheduleNext && hasNextConflict) {
      setOutcomeError(t('conflictDetected'));
      return;
    }
    setOutcomeError(null);
    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        status: outcomeStatus,
        attendance: attendance.filter((a) => a.name.trim() || a.present),
        outcome_notes: outcomeNotes.trim() || undefined,
        procedural_minutes: minutes.trim() || undefined,
        adjournment_reason: outcomeStatus === 'adjourned' ? adjournmentReason.trim() : undefined,
        next_hearing: scheduleNext
          ? {
              scheduled_date: nextForm.scheduled_date,
              scheduled_time: nextForm.start_time,
              duration_minutes: nextDuration,
              courtroom: nextForm.courtroom.trim(),
              presiding_judge_id: nextForm.presiding_judge_id,
              hearing_type: nextForm.hearing_type,
            }
          : null,
      };
      await api.recordHearingOutcome(activeHearing.id, body);
      toast.push('success', outcomeStatus === 'adjourned' ? t('hearingAdjournedMessage') : t('hearingCompletedMessage'));
      if (scheduleNext) toast.push('success', t('nextHearingScheduled'));
      setOutcomeOpen(false);
      await load();
    } catch (e) {
      setOutcomeError(e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const split = useMemo(() => {
    const todayStr = today();
    const upcoming: Hearing[] = [];
    const past: Hearing[] = [];
    for (const h of hearings) {
      if (h.status === 'scheduled' && h.scheduled_date >= todayStr) upcoming.push(h);
      else past.push(h);
    }
    return { upcoming, past };
  }, [hearings]);

  const visible = useMemo(() => {
    const list = tab === 'upcoming' ? split.upcoming : split.past;
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((h) =>
      [h.hearing_code, h.case_number, h.case_title_so, h.case_title_en, h.courtroom, h.presiding_judge_name_so, h.presiding_judge_name_en]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [tab, split, search]);

  const judgesForCase = useMemo(() => {
    if (!selectedCase) return judges;
    return judges.filter((j) => j.court_id === selectedCase.court_id || j.role === 'chief_justice');
  }, [judges, selectedCase]);

  const conflictList = (items: ScheduleConflictItem[] | undefined) => (
    <ul className="mt-1 space-y-1">
      {(items ?? []).map((c) => (
        <li key={c.id} className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] text-amber-900">
          {c.hearing_code} · {c.scheduled_date} {c.scheduled_time}–{c.scheduled_end_time} · {c.courtroom} ·{' '}
          {pick(c.judge_name_so, c.judge_name_en)}
        </li>
      ))}
    </ul>
  );

  return (
    <div>
      <PageHeader
        title={t('hearingsTitle')}
        subtitle={t('hearingsSubtitle')}
        actions={
          <>
            <GhostButton type="button" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> {t('refresh')}
            </GhostButton>
            {canSchedule && (
              <GoldButton type="button" onClick={openSchedule}>
                <Plus className="h-4 w-4" /> {t('scheduleHearing')}
              </GoldButton>
            )}
          </>
        }
      />

      <AlertBox kind="info">
        <p>
          {lang === 'so'
            ? 'Qolka maxkamadda iyo garsooraha labadaba waa la hubiyaa ka hor inta aan fadhi la qorshayn (server-side).'
            : 'Both courtroom and presiding judge availability are validated server-side before a hearing is scheduled.'}
        </p>
        <p className="mt-1 text-xs opacity-90">
          {lang === 'so'
            ? 'Qoraallada fadhigu waa nidaam kaliya — ma aha go\'aan garsoor.'
            : 'Hearing minutes are procedural only — never a judicial decision.'}
        </p>
      </AlertBox>

      <Card className="mt-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 pt-3">
          <Tabs<HearingTab>
            active={tab}
            onChange={setTab}
            tabs={[
              { id: 'upcoming', label: t('upcomingHearingsTab'), count: split.upcoming.length, icon: <CalendarClock className="h-4 w-4" /> },
              { id: 'past', label: t('pastHearingsTab'), count: split.past.length, icon: <Clock className="h-4 w-4" /> },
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
        ) : visible.length === 0 ? (
          <div className="p-6">
            <EmptyState message={t('noRecords')} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-navy-50 text-navy-900">
                <tr>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('hearingCode')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('caseNumber')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('courtroom')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('judgeAssigned')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">
                    {t('date')} · {t('startTime')}–{t('endTime')}
                  </th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('hearingType')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('status')}</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide">{t('actions')}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((h) => (
                  <tr key={h.id} className="border-b border-slate-100 align-top hover:bg-slate-50">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-bold text-navy-900">{h.hearing_code}</td>
                    <td className="max-w-[240px] px-4 py-3">
                      <span className="font-mono text-xs font-semibold">{h.case_number}</span>
                      <span className="block truncate text-[11px] text-slate-500">{pick(h.case_title_so, h.case_title_en)}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {pick(h.court_name_so, h.court_name_en)}
                      <span className="block font-medium text-slate-800">{h.courtroom}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">{pick(h.presiding_judge_name_so, h.presiding_judge_name_en)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                      {formatDateOnly(h.scheduled_date)}
                      <span className="block font-medium text-slate-800">
                        {h.scheduled_time?.slice(0, 5)} – {h.scheduled_end_time ?? addMinutes(h.scheduled_time, h.duration_minutes)} EAT
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{enumLabel('hearingType', h.hearing_type)}</td>
                    <td className="px-4 py-3">
                      <StatusBadge value={h.status} label={enumLabel('hearingStatus', h.status)} />
                      {h.adjournment_reason && (
                        <span className="mt-1 block max-w-[180px] truncate text-[11px] italic text-amber-700" title={h.adjournment_reason}>
                          {h.adjournment_reason}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canRecord ? (
                        <GhostButton type="button" onClick={() => openOutcome(h)}>
                          <Pencil className="h-4 w-4" /> {t('recordOutcome')}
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

      {/* ---------------- Schedule hearing ---------------- */}
      <Modal
        open={scheduleOpen}
        onClose={() => setScheduleOpen(false)}
        title={t('scheduleHearing')}
        subtitle={lang === 'so' ? 'Isku-dhaca qolka iyo garsooraha waa la hubiyaa.' : 'Courtroom and judge conflicts are checked automatically.'}
        wide
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitSchedule();
          }}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2"
        >
          <Field label={t('caseNumber')} required className="sm:col-span-2">
            <SelectInput
              value={form.case_id}
              onChange={(e) => {
                const nextCase = cases.find((c) => c.id === e.target.value) ?? null;
                const courtJudges = nextCase ? judges.filter((j) => j.court_id === nextCase.court_id) : judges;
                setForm((f) => ({
                  ...f,
                  case_id: e.target.value,
                  presiding_judge_id: courtJudges.some((j) => j.id === f.presiding_judge_id) ? f.presiding_judge_id : (courtJudges[0]?.id ?? ''),
                }));
              }}
              required
            >
              <option value="">{t('selectPlaceholder')}</option>
              {schedulableCases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.case_number} — {pick(c.title_so, c.title_en)}
                </option>
              ))}
            </SelectInput>
          </Field>

          <Field label={t('courtroom')} required>
            <TextInput value={form.courtroom} onChange={(e) => setForm({ ...form, courtroom: e.target.value })} required />
          </Field>
          <Field label={t('judgeAssigned')} required hint={t('eligibleJudgesHint')}>
            <SelectInput value={form.presiding_judge_id} onChange={(e) => setForm({ ...form, presiding_judge_id: e.target.value })} required>
              <option value="">{t('selectPlaceholder')}</option>
              {judgesForCase.map((j) => (
                <option key={j.id} value={j.id}>
                  {pick(j.full_name_so, j.full_name_en)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('date')} required>
            <TextInput type="date" value={form.scheduled_date} onChange={(e) => setForm({ ...form, scheduled_date: e.target.value })} required />
          </Field>
          <Field label={t('hearingType')} required>
            <SelectInput value={form.hearing_type} onChange={(e) => setForm({ ...form, hearing_type: e.target.value })}>
              {['first_hearing', 'evidence_session', 'plea_hearing', 'judgment_delivery', 'appellate_review', 'case_management'].map((s) => (
                <option key={s} value={s}>
                  {enumLabel('hearingType', s)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('startTime')} required>
            <TextInput type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} required />
          </Field>
          <Field
            label={t('endTime')}
            required
            hint={durationValid ? `${t('durationMinutes')}: ${duration}` : t('endTimeAfterStartError')}
          >
            <TextInput
              type="time"
              value={form.end_time}
              onChange={(e) => setForm({ ...form, end_time: e.target.value })}
              required
              min={form.start_time}
            />
          </Field>

          <div className="sm:col-span-2">
            {conflictBusy ? (
              <p className="text-xs text-slate-500">{t('loading')}</p>
            ) : hasConflict ? (
              <AlertBox kind="warning">
                <p className="font-semibold">{t('conflictDetected')}</p>
                {conflicts?.courtroom.length ? (
                  <div className="mt-2">
                    <p className="text-xs font-semibold">{t('courtroomConflictLabel')}</p>
                    {conflictList(conflicts.courtroom)}
                  </div>
                ) : null}
                {conflicts?.judge.length ? (
                  <div className="mt-2">
                    <p className="text-xs font-semibold">{t('judgeConflictLabel')}</p>
                    {conflictList(conflicts.judge)}
                  </div>
                ) : null}
              </AlertBox>
            ) : conflicts ? (
              <p className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
                <CheckCircle2 className="h-4 w-4" /> {t('noConflictsFound')}
              </p>
            ) : null}
          </div>

          {scheduleError && (
            <div className="sm:col-span-2">
              <AlertBox kind="error">{scheduleError}</AlertBox>
            </div>
          )}

          <div className="sm:col-span-2">
            <FormActions
              cancelLabel={t('cancel')}
              submitLabel={t('scheduleHearing')}
              busy={busy}
              onCancel={() => setScheduleOpen(false)}
            />
          </div>
        </form>
      </Modal>

      {/* ---------------- Record outcome ---------------- */}
      <Modal
        open={outcomeOpen}
        onClose={() => setOutcomeOpen(false)}
        title={activeHearing ? `${t('recordOutcome')} — ${activeHearing.hearing_code}` : t('recordOutcome')}
        subtitle={activeHearing ? `${activeHearing.case_number} · ${formatDateOnly(activeHearing.scheduled_date)}` : undefined}
        wide
      >
        {activeHearing && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitOutcome();
            }}
            className="space-y-5"
          >
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <DetailRow label={t('courtroom')}>{activeHearing.courtroom}</DetailRow>
              <DetailRow label={t('judgeAssigned')}>{pick(activeHearing.presiding_judge_name_so, activeHearing.presiding_judge_name_en)}</DetailRow>
              <DetailRow label={t('startTime')}>{activeHearing.scheduled_time?.slice(0, 5)} EAT</DetailRow>
              <DetailRow label={t('endTime')}>{activeHearing.scheduled_end_time}</DetailRow>
            </dl>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label={t('hearingOutcome')} required>
                <SelectInput value={outcomeStatus} onChange={(e) => setOutcomeStatus(e.target.value as typeof outcomeStatus)}>
                  {['completed', 'adjourned', 'cancelled'].map((s) => (
                    <option key={s} value={s}>
                      {enumLabel('hearingStatus', s)}
                    </option>
                  ))}
                </SelectInput>
              </Field>
              <Field label={t('attendanceSummary')} hint={t('attendanceHint')}>
                <span className="inline-flex items-center gap-1 text-xs text-slate-600">
                  <Users className="h-4 w-4" /> {attendance.filter((a) => a.present).length}/{attendance.length} {t('present')}
                </span>
              </Field>
            </div>

            <section>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">{t('attendance')}</p>
              <div className="space-y-2">
                {attendance.map((entry, idx) => (
                  <div key={`${entry.role}-${idx}`} className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 p-2 sm:grid-cols-[150px_1fr_130px_40px]">
                    <TextInput
                      value={entry.role}
                      onChange={(e) => setAttendance((prev) => prev.map((a, i) => (i === idx ? { ...a, role: e.target.value } : a)))}
                      aria-label={t('role')}
                      placeholder={t('role')}
                    />
                    <TextInput
                      value={entry.name}
                      onChange={(e) => setAttendance((prev) => prev.map((a, i) => (i === idx ? { ...a, name: e.target.value } : a)))}
                      aria-label={lang === 'so' ? 'Magaca qofka' : 'Participant name'}
                      placeholder={lang === 'so' ? 'Magaca qofka (tusaale)' : 'Name (demo)'}
                    />
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={entry.present}
                        onChange={(e) => setAttendance((prev) => prev.map((a, i) => (i === idx ? { ...a, present: e.target.checked } : a)))}
                        className="h-4 w-4 rounded border-slate-300"
                      />
                      {entry.present ? t('present') : t('absent')}
                    </label>
                    <GhostButton
                      type="button"
                      onClick={() => setAttendance((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={lang === 'so' ? 'Tirtir' : 'Remove'}
                    >
                      <Trash2 className="h-4 w-4" />
                    </GhostButton>
                  </div>
                ))}
              </div>
              <GhostButton
                type="button"
                className="mt-2"
                onClick={() => setAttendance((prev) => [...prev, { role: 'other', name: '', present: false }])}
              >
                <Plus className="h-4 w-4" /> {lang === 'so' ? 'Ku dar qof' : 'Add participant'}
              </GhostButton>
            </section>

            {outcomeStatus === 'adjourned' && (
              <Field label={t('adjournmentReason')} required hint={t('workflowReasonNote')}>
                <TextArea value={adjournmentReason} onChange={(e) => setAdjournmentReason(e.target.value)} rows={3} required />
              </Field>
            )}

            <Field label={t('outcomeNotes')}>
              <TextArea value={outcomeNotes} onChange={(e) => setOutcomeNotes(e.target.value)} rows={3} />
            </Field>

            <Field label={t('proceduralMinutes')} hint={lang === 'so' ? 'Nidaam kaliya — ma aha go\'aan garsoor.' : 'Procedural only — never a judicial decision.'}>
              <TextArea value={minutes} onChange={(e) => setMinutes(e.target.value)} rows={3} />
            </Field>

            <section className="rounded-lg border border-slate-200 p-3">
              <label className="flex items-center gap-2 text-sm font-semibold text-navy-900">
                <input
                  type="checkbox"
                  checked={scheduleNext}
                  onChange={(e) => setScheduleNext(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                {t('scheduleNextHearing')} <span className="text-[11px] font-normal text-slate-500">({t('nextHearingOptional')})</span>
              </label>
              {scheduleNext && (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label={t('date')} required>
                    <TextInput
                      type="date"
                      value={nextForm.scheduled_date}
                      onChange={(e) => setNextForm({ ...nextForm, scheduled_date: e.target.value })}
                      required
                    />
                  </Field>
                  <Field label={t('hearingType')} required>
                    <SelectInput value={nextForm.hearing_type} onChange={(e) => setNextForm({ ...nextForm, hearing_type: e.target.value })}>
                      {['first_hearing', 'evidence_session', 'plea_hearing', 'judgment_delivery', 'appellate_review', 'case_management'].map((s) => (
                        <option key={s} value={s}>
                          {enumLabel('hearingType', s)}
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                  <Field label={t('startTime')} required>
                    <TextInput type="time" value={nextForm.start_time} onChange={(e) => setNextForm({ ...nextForm, start_time: e.target.value })} required />
                  </Field>
                  <Field
                    label={t('endTime')}
                    required
                    hint={nextDurationValid ? `${t('durationMinutes')}: ${nextDuration}` : t('endTimeAfterStartError')}
                  >
                    <TextInput type="time" value={nextForm.end_time} onChange={(e) => setNextForm({ ...nextForm, end_time: e.target.value })} required />
                  </Field>
                  <Field label={t('courtroom')} required>
                    <TextInput value={nextForm.courtroom} onChange={(e) => setNextForm({ ...nextForm, courtroom: e.target.value })} required />
                  </Field>
                  <Field label={t('judgeAssigned')}>
                    <SelectInput value={nextForm.presiding_judge_id} onChange={(e) => setNextForm({ ...nextForm, presiding_judge_id: e.target.value })}>
                      <option value="">{t('selectPlaceholder')}</option>
                      {judges
                        .filter((j) => j.court_id === activeHearing.court_id || j.role === 'chief_justice')
                        .map((j) => (
                          <option key={j.id} value={j.id}>
                            {pick(j.full_name_so, j.full_name_en)}
                          </option>
                        ))}
                    </SelectInput>
                  </Field>
                  {hasNextConflict && (
                    <div className="sm:col-span-2">
                      <AlertBox kind="warning">
                        <p className="font-semibold">{t('conflictDetected')}</p>
                        {conflictList(nextConflicts?.courtroom)}
                        {conflictList(nextConflicts?.judge)}
                      </AlertBox>
                    </div>
                  )}
                </div>
              )}
            </section>

            {outcomeError && <AlertBox kind="error">{outcomeError}</AlertBox>}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
              <GhostButton type="button" onClick={() => setOutcomeOpen(false)}>
                {t('cancel')}
              </GhostButton>
              <PrimaryButton type="submit" disabled={busy || (outcomeStatus === 'adjourned' && adjournmentReason.trim().length < 10)}>
                {t('recordOutcome')}
              </PrimaryButton>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
