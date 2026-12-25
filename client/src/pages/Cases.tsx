import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, Lock, Plus, Search } from 'lucide-react';
import type { Court, CourtCase, UserProfile } from '@rcms/shared';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatDateOnly, useLang } from '../lib/i18n.js';
import {
  AlertBox,
  Card,
  Field,
  FormActions,
  GhostButton,
  GoldButton,
  Modal,
  PageHeader,
  SelectInput,
  Spinner,
  StatusBadge,
  TextArea,
  TextInput,
  useToasts,
} from '../components/ui.js';

const emptyForm = {
  title_so: '',
  title_en: '',
  case_type: 'civil',
  court_id: '',
  assigned_judge_id: '',
  plaintiff_or_claimant_demo: '',
  defendant_or_respondent_demo: '',
  confidentiality_level: 'public_record',
  filing_date: new Date().toISOString().slice(0, 10),
  summary_so: '',
  summary_en: '',
  legal_notes: '',
};

const STATUSES = ['registered', 'active', 'scheduled', 'under_judgment', 'closed', 'appealed', 'archived'];
const CASE_TYPES = ['civil', 'criminal', 'family', 'land_property', 'commercial', 'administrative', 'personal_status'];

export default function CasesPage() {
  const { t, lang, pick, enumLabel } = useLang();
  const { can } = useAuth();
  const navigate = useNavigate();
  const toast = useToasts();

  const [cases, setCases] = useState<CourtCase[]>([]);
  const [hiddenCount, setHiddenCount] = useState(0);
  const [courts, setCourts] = useState<Court[]>([]);
  const [judges, setJudges] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [confFilter, setConfFilter] = useState('all');
  const [courtFilter, setCourtFilter] = useState('all');

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canCreate = can('cases:create');
  const canManageConf = can('cases:manage_confidential_access');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('q', search.trim());
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (typeFilter !== 'all') qs.set('case_type', typeFilter);
      if (confFilter !== 'all') qs.set('confidentiality', confFilter);
      if (courtFilter !== 'all') qs.set('court_id', courtFilter);
      const [casesRes, courtsRes, judgesRes] = await Promise.all([
        api.cases(qs.toString() ? `?${qs.toString()}` : ''),
        api.courts(),
        api.judicialOfficers().catch(() => ({ users: [] as UserProfile[] })),
      ]);
      setCases(casesRes.cases);
      setHiddenCount(casesRes.hiddenConfidentialCount);
      setCourts(courtsRes.courts.filter((c) => c.court_level !== 'supreme_court_external'));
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
  }, [statusFilter, typeFilter, confFilter, courtFilter]);

  const openCreate = () => {
    setForm({ ...emptyForm, court_id: courts[0]?.id ?? '', assigned_judge_id: '' });
    setFormError(null);
    setCreateOpen(true);
  };

  const onCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.court_id) {
      setFormError(t('selectPlaceholder'));
      return;
    }
    setFormError(null);
    setBusy(true);
    try {
      await api.createCase({
        ...form,
        assigned_judge_id: form.assigned_judge_id || null,
        legal_notes: form.legal_notes || null,
        status: 'registered',
      });
      toast.push('success', t('savedSuccessfully'));
      setCreateOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={t('casesTitle')}
        subtitle={t('casesSubtitle')}
        actions={
          canCreate ? (
            <GoldButton type="button" onClick={openCreate}>
              <Plus className="h-4 w-4" /> {t('registerCase')}
            </GoldButton>
          ) : undefined
        }
      />

      {hiddenCount > 0 && (
        <div className="mb-4">
          <AlertBox kind="warning">
            {hiddenCount}{' '}
            {lang === 'so'
              ? 'kiis qarsoon ayaa laga qariyay akoonkaaga (default-deny).'
              : 'confidential case(s) hidden from your account (default-deny).'}
          </AlertBox>
        </div>
      )}

      <Card className="mb-4 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <TextInput
              className="pl-9"
              placeholder={t('search')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void load();
              }}
              aria-label={t('search')}
            />
          </div>
          <SelectInput value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label={t('status')}>
            <option value="all">{t('all')}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {enumLabel('caseStatus', s)}
              </option>
            ))}
          </SelectInput>
          <SelectInput value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label={t('caseType')}>
            <option value="all">{t('allTypes')}</option>
            {CASE_TYPES.map((s) => (
              <option key={s} value={s}>
                {enumLabel('caseType', s)}
              </option>
            ))}
          </SelectInput>
          <SelectInput value={confFilter} onChange={(e) => setConfFilter(e.target.value)} aria-label={t('confidentiality')}>
            <option value="all">{t('all')}</option>
            <option value="public_record">{enumLabel('confidentiality', 'public_record')}</option>
            <option value="restricted">{enumLabel('confidentiality', 'restricted')}</option>
            <option value="confidential">{enumLabel('confidentiality', 'confidential')}</option>
          </SelectInput>
          <SelectInput value={courtFilter} onChange={(e) => setCourtFilter(e.target.value)} aria-label={t('court')}>
            <option value="all">{t('allCourts')}</option>
            {courts.map((c) => (
              <option key={c.id} value={c.id}>
                {pick(c.name_so, c.name_en)}
              </option>
            ))}
          </SelectInput>
        </div>
      </Card>

      {loading ? (
        <Spinner />
      ) : error ? (
        <AlertBox kind="error">{error}</AlertBox>
      ) : cases.length === 0 ? (
        <AlertBox kind="info">{t('noRecords')}</AlertBox>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-navy-50 text-navy-900">
              <tr>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('caseNumber')}</th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('caseTitle')}</th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('court')}</th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('caseType')}</th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('confidentiality')}</th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('status')}</th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('filingDate')}</th>
                <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide">{t('actions')}</th>
              </tr>
            </thead>
            <tbody>
              {cases.map((c) => (
                <tr key={c.id} className="cursor-pointer border-b border-slate-100 align-top hover:bg-slate-50" onClick={() => navigate(`/cases/${c.id}`)}>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-bold text-navy-900">{c.case_number}</td>
                  <td className="max-w-[320px] px-4 py-3">
                    <span className="block truncate text-sm font-medium text-slate-800">{pick(c.title_so, c.title_en)}</span>
                    <span className="block truncate text-[11px] text-slate-500">
                      {c.plaintiff_or_claimant_demo} · {c.defendant_or_respondent_demo}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{pick(c.court_name_so, c.court_name_en)}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{enumLabel('caseType', c.case_type)}</td>
                  <td className="px-4 py-3">
                    <StatusBadge value={c.confidentiality_level} label={enumLabel('confidentiality', c.confidentiality_level)} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge value={c.status} label={enumLabel('caseStatus', c.status)} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{formatDateOnly(c.filing_date)}</td>
                  <td className="px-4 py-3 text-right">
                    <GhostButton
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(`/cases/${c.id}`);
                      }}
                    >
                      <Eye className="h-4 w-4" /> {t('openCase')}
                    </GhostButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t('registerCase')} subtitle={t('casesSubtitle')} wide>
        <form onSubmit={onCreate} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={`${t('caseTitle')} (SO)`} required>
            <TextInput value={form.title_so} onChange={(e) => setForm({ ...form, title_so: e.target.value })} required />
          </Field>
          <Field label={`${t('caseTitle')} (EN)`} required>
            <TextInput value={form.title_en} onChange={(e) => setForm({ ...form, title_en: e.target.value })} required />
          </Field>
          <Field label={t('caseType')} required>
            <SelectInput value={form.case_type} onChange={(e) => setForm({ ...form, case_type: e.target.value })}>
              {CASE_TYPES.map((s) => (
                <option key={s} value={s}>
                  {enumLabel('caseType', s)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('court')} required>
            <SelectInput value={form.court_id} onChange={(e) => setForm({ ...form, court_id: e.target.value })} required>
              <option value="">{t('selectPlaceholder')}</option>
              {courts.map((c) => (
                <option key={c.id} value={c.id}>
                  {pick(c.name_so, c.name_en)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('plaintiff')} required hint="DEMO">
            <TextInput
              value={form.plaintiff_or_claimant_demo}
              onChange={(e) => setForm({ ...form, plaintiff_or_claimant_demo: e.target.value })}
              required
            />
          </Field>
          <Field label={t('defendant')} required hint="DEMO">
            <TextInput
              value={form.defendant_or_respondent_demo}
              onChange={(e) => setForm({ ...form, defendant_or_respondent_demo: e.target.value })}
              required
            />
          </Field>
          <Field label={t('filingDate')} required>
            <TextInput type="date" value={form.filing_date} onChange={(e) => setForm({ ...form, filing_date: e.target.value })} required />
          </Field>
          <Field label={t('confidentiality')} required>
            <SelectInput
              value={form.confidentiality_level}
              onChange={(e) => setForm({ ...form, confidentiality_level: e.target.value })}
            >
              <option value="public_record">{enumLabel('confidentiality', 'public_record')}</option>
              <option value="restricted">{enumLabel('confidentiality', 'restricted')}</option>
              <option value="confidential" disabled={!canManageConf}>
                {enumLabel('confidentiality', 'confidential')}
                {!canManageConf ? ` — ${t('onlyJudicialAllowed')}` : ''}
              </option>
            </SelectInput>
          </Field>
          <Field label={t('assignedJudge')} hint={t('eligibleJudgesHint')}>
            <SelectInput value={form.assigned_judge_id} onChange={(e) => setForm({ ...form, assigned_judge_id: e.target.value })}>
              <option value="">{t('selectPlaceholder')}</option>
              {judges
                .filter((j) => !form.court_id || j.court_id === form.court_id)
                .map((j) => (
                  <option key={j.id} value={j.id}>
                    {pick(j.full_name_so, j.full_name_en)}
                  </option>
                ))}
            </SelectInput>
          </Field>
          <Field label={`${t('summary')} (SO)`} required className="sm:col-span-2">
            <TextArea value={form.summary_so} onChange={(e) => setForm({ ...form, summary_so: e.target.value })} rows={3} required />
          </Field>
          <Field label={`${t('summary')} (EN)`} required className="sm:col-span-2">
            <TextArea value={form.summary_en} onChange={(e) => setForm({ ...form, summary_en: e.target.value })} rows={3} required />
          </Field>
          <Field label={t('legalNotes')} className="sm:col-span-2">
            <TextArea value={form.legal_notes} onChange={(e) => setForm({ ...form, legal_notes: e.target.value })} rows={2} />
          </Field>

          {formError && (
            <div className="sm:col-span-2">
              <AlertBox kind="error">{formError}</AlertBox>
            </div>
          )}
          {!canManageConf && form.confidentiality_level === 'confidential' && (
            <div className="sm:col-span-2">
              <AlertBox kind="warning">
                <Lock className="mr-1 inline h-3.5 w-3.5" /> {t('onlyJudicialAllowed')}
              </AlertBox>
            </div>
          )}

          <div className="sm:col-span-2">
            <FormActions cancelLabel={t('cancel')} submitLabel={t('registerCase')} busy={busy} onCancel={() => setCreateOpen(false)} />
          </div>
        </form>
      </Modal>
    </div>
  );
}
