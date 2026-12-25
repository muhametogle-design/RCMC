import { useEffect, useState, type FormEvent } from 'react';
import { CalendarClock, Pencil, Plus } from 'lucide-react';
import type { CourtCase, Hearing, UserProfile } from '@rcms/shared';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatDateOnly, useLang } from '../lib/i18n.js';
import {
  AlertBox,
  Card,
  Field,
  FormActions,
  GhostButton,
  Modal,
  PageHeader,
  PrimaryButton,
  SelectInput,
  Spinner,
  StatusBadge,
  TextArea,
  TextInput,
  useToasts,
} from '../components/ui.js';

export default function HearingsPage() {
  const { t, lang, pick, enumLabel } = useLang();
  const { can } = useAuth();
  const toast = useToasts();
  const [hearings, setHearings] = useState<Hearing[]>([]);
  const [cases, setCases] = useState<CourtCase[]>([]);
  const [judges, setJudges] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<Hearing | null>(null);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    case_id: '',
    courtroom: 'Qolka 1A',
    presiding_judge_id: '',
    scheduled_date: new Date().toISOString().slice(0, 10),
    scheduled_time: '09:30',
    duration_minutes: 60,
    hearing_type: 'first_hearing',
    procedural_minutes: '',
    status: 'scheduled',
  });

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = statusFilter !== 'all' ? `?status=${statusFilter}` : '';
      const [hearingsRes, casesRes, judgesRes] = await Promise.all([
        api.hearings(qs),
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
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  const canSchedule = can('hearings:schedule');

  const openCreate = () => {
    setEditing(null);
    setForm({
      case_id: '',
      courtroom: 'Qolka 1A',
      presiding_judge_id: judges[0]?.id ?? '',
      scheduled_date: new Date().toISOString().slice(0, 10),
      scheduled_time: '09:30',
      duration_minutes: 60,
      hearing_type: 'first_hearing',
      procedural_minutes: '',
      status: 'scheduled',
    });
    setCreateOpen(true);
  };

  const openEdit = (h: Hearing) => {
    setEditing(h);
    setForm({
      case_id: h.case_id,
      courtroom: h.courtroom,
      presiding_judge_id: h.presiding_judge_id,
      scheduled_date: h.scheduled_date.slice(0, 10),
      scheduled_time: h.scheduled_time.slice(0, 5),
      duration_minutes: h.duration_minutes,
      hearing_type: h.hearing_type,
      procedural_minutes: h.procedural_minutes ?? '',
      status: h.status,
    });
    setCreateOpen(true);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (editing) {
        await api.updateHearing(editing.id, {
          scheduled_date: form.scheduled_date,
          scheduled_time: form.scheduled_time,
          courtroom: form.courtroom,
          duration_minutes: Number(form.duration_minutes),
          hearing_type: form.hearing_type,
          status: form.status,
          procedural_minutes: form.procedural_minutes || '',
        });
        toast.push('success', lang === 'so' ? 'Dhageysiga waa la cusboonaysiiyay.' : 'Hearing updated.');
      } else {
        await api.createHearing({
          case_id: form.case_id,
          courtroom: form.courtroom,
          presiding_judge_id: form.presiding_judge_id,
          scheduled_date: form.scheduled_date,
          scheduled_time: form.scheduled_time,
          duration_minutes: Number(form.duration_minutes),
          hearing_type: form.hearing_type,
          procedural_minutes: form.procedural_minutes || null,
        });
        toast.push('success', lang === 'so' ? 'Dhageysi cusub waa la qorsheeyay.' : 'Hearing scheduled.');
      }
      setCreateOpen(false);
      setEditing(null);
      await load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('errorOccurred');
      toast.push('error', msg.includes('already booked') || msg.includes('conflict') ? `${t('courtroomConflictError')} (${msg})` : msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={t('hearingsTitle')}
        subtitle={t('hearingsSubtitle')}
        actions={
          canSchedule ? (
            <PrimaryButton onClick={openCreate}>
              <Plus className="h-4 w-4" /> {t('scheduleHearing')}
            </PrimaryButton>
          ) : undefined
        }
      />

      <AlertBox kind="info">
        {lang === 'so'
          ? 'Qoraallada fadhiga (procedural minutes) waa diiwaan nidaam oo keliya — marna ma aha go\'aan garsoor. Go\'aannada waxaa diiwaangeliya oo keliya Garsoorayaasha/Guddoomiyaha bogga Go\'aannada.'
          : 'Procedural minutes are a clerical record only — never a judicial decision. Judgments are recorded exclusively by Judges/Chief Justice on the Judgments page.'}
      </AlertBox>

      {error && (
        <div className="mt-4">
          <AlertBox kind="error">{error}</AlertBox>
        </div>
      )}

      <Card className="mt-5 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('status')}>
            <SelectInput value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="min-w-[200px]">
              <option value="all">{t('all')}</option>
              {['scheduled', 'completed', 'adjourned', 'cancelled'].map((s) => (
                <option key={s} value={s}>
                  {enumLabel('hearingStatus', s)}
                </option>
              ))}
            </SelectInput>
          </Field>
        </div>
      </Card>

      {loading ? (
        <Spinner />
      ) : (
        <Card className="mt-4 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-sm">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('hearingCode')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('caseNumber')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('court')} / {t('courtroom')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{lang === 'so' ? 'Garsooraha' : 'Presiding Judge'}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('date')} ({t('scheduledTime')})</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('hearingType')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('status')}</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide">{t('actions')}</th>
                </tr>
              </thead>
              <tbody>
                {hearings.map((h) => (
                  <tr key={h.id} className="border-b border-slate-100 align-top hover:bg-slate-50">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-bold text-navy-900">{h.hearing_code}</td>
                    <td className="max-w-[290px] px-4 py-3">
                      <span className="font-mono text-xs font-semibold">{h.case_number}</span>
                      <span className="block truncate text-xs text-slate-500">{pick(h.case_title_so, h.case_title_en)}</span>
                      {h.procedural_minutes && <span className="mt-1 block truncate text-[11px] italic text-slate-400" title={h.procedural_minutes}>{h.procedural_minutes}</span>}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {pick(h.court_name_so, h.court_name_en)}
                      <span className="block text-xs font-medium text-slate-800">{h.courtroom}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{pick(h.presiding_judge_name_so, h.presiding_judge_name_en)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                      {formatDateOnly(h.scheduled_date)} · {h.scheduled_time?.slice(0, 5)} EAT
                      <span className="block text-slate-400">{h.duration_minutes} {lang === 'so' ? 'daqiiqo' : 'min'}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{enumLabel('hearingType', h.hearing_type)}</td>
                    <td className="px-4 py-3">
                      <StatusBadge value={h.status} label={enumLabel('hearingStatus', h.status)} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {(can('hearings:record_minutes') || can('hearings:schedule')) && (
                        <GhostButton type="button" onClick={() => openEdit(h)}>
                          <Pencil className="h-4 w-4" /> {t('recordMinutes')}
                        </GhostButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {hearings.length === 0 && (
              <p className="flex items-center justify-center gap-2 px-4 py-10 text-center text-sm text-slate-500">
                <CalendarClock className="h-5 w-5" /> {t('noRecords')}
              </p>
            )}
          </div>
        </Card>
      )}

      <Modal
        open={createOpen}
        onClose={() => { setCreateOpen(false); setEditing(null); }}
        title={editing ? `${t('recordMinutes')} — ${editing.hearing_code}` : t('scheduleHearing')}
        subtitle={lang === 'so' ? 'Qolka maxkamaddu lama kala-dhigi karo waqti isku mid ah (server ayaa hubiya).' : 'Courtroom double-booking is prevented server-side.'}
        wide
      >
        <form onSubmit={onSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {!editing && (
            <>
              <Field label={t('caseNumber')} required className="sm:col-span-2">
                <SelectInput value={form.case_id} onChange={(e) => setForm({ ...form, case_id: e.target.value })} required>
                  <option value="">{lang === 'so' ? '— Dooro kiis —' : '— Select case —'}</option>
                  {cases.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.case_number} — {pick(c.title_so, c.title_en)}
                    </option>
                  ))}
                </SelectInput>
              </Field>
              <Field label={lang === 'so' ? 'Garsooraha Fadhi-guddoomiyaha' : 'Presiding Judge'} required>
                <SelectInput value={form.presiding_judge_id} onChange={(e) => setForm({ ...form, presiding_judge_id: e.target.value })} required>
                  <option value="">{lang === 'so' ? '— Dooro garsoore —' : '— Select judge —'}</option>
                  {judges.map((j) => (
                    <option key={j.id} value={j.id}>
                      {pick(j.full_name_so, j.full_name_en)}
                    </option>
                  ))}
                </SelectInput>
              </Field>
            </>
          )}
          <Field label={t('courtroom')} required>
            <TextInput value={form.courtroom} onChange={(e) => setForm({ ...form, courtroom: e.target.value })} required placeholder="e.g. Qolka 1A" />
          </Field>
          <Field label={t('date')} required>
            <TextInput type="date" value={form.scheduled_date} onChange={(e) => setForm({ ...form, scheduled_date: e.target.value })} required />
          </Field>
          <Field label={t('scheduledTime')} required>
            <TextInput type="time" value={form.scheduled_time} onChange={(e) => setForm({ ...form, scheduled_time: e.target.value })} required />
          </Field>
          <Field label={t('durationMinutes')} required>
            <TextInput type="number" min={15} max={480} value={form.duration_minutes} onChange={(e) => setForm({ ...form, duration_minutes: Number(e.target.value) })} required />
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
          {editing && (
            <Field label={t('status')}>
              <SelectInput value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {['scheduled', 'completed', 'adjourned', 'cancelled'].map((s) => (
                  <option key={s} value={s}>
                    {enumLabel('hearingStatus', s)}
                  </option>
                ))}
              </SelectInput>
            </Field>
          )}
          <Field label={t('proceduralMinutes')} className="sm:col-span-2" hint={lang === 'so' ? 'Qoraal nidaam oo keliya — ma aha go\'aan garsoor.' : 'Clerical record only — not a judicial decision.'}>
            <TextArea value={form.procedural_minutes} onChange={(e) => setForm({ ...form, procedural_minutes: e.target.value })} rows={4} />
          </Field>
          <div className="sm:col-span-2">
            <FormActions cancelLabel={t('cancel')} submitLabel={editing ? t('save') : t('scheduleHearing')} busy={busy} onCancel={() => { setCreateOpen(false); setEditing(null); }} />
          </div>
        </form>
      </Modal>
    </div>
  );
}
