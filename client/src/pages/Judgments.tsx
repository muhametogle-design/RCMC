import { useEffect, useState, type FormEvent } from 'react';
import { Eye, Gavel, Plus, Stamp } from 'lucide-react';
import type { CourtCase, Judgment, UserProfile } from '@rcms/shared';
import { isJudicialOfficerRole } from '@rcms/shared';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatDateTime, useLang } from '../lib/i18n.js';
import {
  AlertBox,
  Card,
  DetailRow,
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

export default function JudgmentsPage() {
  const { t, lang, pick, enumLabel } = useLang();
  const { user, can } = useAuth();
  const toast = useToasts();
  const [judgments, setJudgments] = useState<Judgment[]>([]);
  const [cases, setCases] = useState<CourtCase[]>([]);
  const [judges, setJudges] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [detail, setDetail] = useState<Judgment | null>(null);
  const [busy, setBusy] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);

  const [form, setForm] = useState({
    case_id: '',
    presiding_judge_id: '',
    judgment_type: 'final_judgment',
    title_so: '',
    title_en: '',
    legal_basis_so: '',
    legal_basis_en: '',
    operative_text_so: '',
    operative_text_en: '',
    declaration: false,
  });

  const isJudicial = user ? isJudicialOfficerRole(user.role) : false;
  const canRecord = can('judgments:record') && isJudicial;
  const canApprove = can('judgments:approve') && isJudicial;

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = statusFilter !== 'all' ? `?status=${statusFilter}` : '';
      const [judgmentsRes, casesRes, judgesRes] = await Promise.all([
        api.judgments(qs),
        api.cases('?limit=200'),
        api.judicialOfficers().catch(() => ({ users: [] as UserProfile[] })),
      ]);
      setJudgments(judgmentsRes.judgments);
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

  const openCreate = () => {
    setForm({
      case_id: '',
      presiding_judge_id: user?.id ?? '',
      judgment_type: 'final_judgment',
      title_so: '',
      title_en: '',
      legal_basis_so: '',
      legal_basis_en: '',
      operative_text_so: '',
      operative_text_en: '',
      declaration: false,
    });
    setCreateOpen(true);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.declaration) {
      toast.push('error', lang === 'so' ? 'Bayaanka garsoorka waa lagama maarmaan.' : 'The judicial declaration is required.');
      return;
    }
    setBusy(true);
    try {
      const created = await api.createJudgment({
        case_id: form.case_id,
        presiding_judge_id: form.presiding_judge_id || user?.id,
        judgment_type: form.judgment_type,
        title_so: form.title_so,
        title_en: form.title_en,
        legal_basis_so: form.legal_basis_so,
        legal_basis_en: form.legal_basis_en,
        operative_text_so: form.operative_text_so,
        operative_text_en: form.operative_text_en,
        judicial_declaration: true,
      });
      toast.push('success', `${lang === 'so' ? 'Go\'aan waa la diiwaangeliyay (qabyo — ansixin sugaya)' : 'Judgment recorded (draft pending approval)'}: ${created.judgment.judgment_number}`);
      setCreateOpen(false);
      await load();
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const onApprove = async (j: Judgment) => {
    if (!window.confirm(lang === 'so' ? `Ma hubtaa inaad ansixiso oo soo-saarto ${j.judgment_number}? Talaabadan waxaa lagu qoraa Diiwaanka Hubinta.` : `Approve and issue ${j.judgment_number}? This action is written to the Audit Log.`)) return;
    setApprovingId(j.id);
    try {
      await api.approveJudgment(j.id);
      toast.push('success', lang === 'so' ? 'Go\'aanka waa la ansixiyay oo la soo saaray.' : 'Judgment approved and issued.');
      await load();
      if (detail?.id === j.id) {
        const fresh = (await api.judgments()).judgments.find((x) => x.id === j.id);
        if (fresh) setDetail(fresh);
      }
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : t('errorOccurred'));
    } finally {
      setApprovingId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title={t('judgmentsTitle')}
        subtitle={t('judgmentsSubtitle')}
        actions={
          canRecord ? (
            <PrimaryButton onClick={openCreate}>
              <Plus className="h-4 w-4" /> {t('recordJudgment')}
            </PrimaryButton>
          ) : undefined
        }
      />

      <div className="space-y-3">
        <AlertBox kind="warning">{t('judicialExclusivityBanner')}</AlertBox>
        {!isJudicial && <AlertBox kind="error">{t('onlyJudicialAllowed')}</AlertBox>}
      </div>

      {error && (
        <div className="mt-4">
          <AlertBox kind="error">{error}</AlertBox>
        </div>
      )}

      <Card className="mt-5 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('status')}>
            <SelectInput value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="min-w-[220px]">
              <option value="all">{t('all')}</option>
              {['draft_pending_signature', 'approved_issued', 'amended', 'sealed'].map((s) => (
                <option key={s} value={s}>
                  {enumLabel('judgmentStatus', s)}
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
            <table className="w-full min-w-[940px] text-left text-sm">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('judgmentNumber')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('judgmentTitle')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('judgmentType')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{lang === 'so' ? 'Garsooraha' : 'Presiding Judge'}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('status')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('approvedBy')}</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide">{t('actions')}</th>
                </tr>
              </thead>
              <tbody>
                {judgments.map((j) => (
                  <tr key={j.id} className="border-b border-slate-100 align-top hover:bg-slate-50">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-bold text-navy-900">{j.judgment_number}</td>
                    <td className="max-w-[300px] px-4 py-3">
                      <span className="line-clamp-2 font-medium text-slate-800">{pick(j.title_so, j.title_en)}</span>
                      <span className="block truncate font-mono text-[11px] text-slate-400">{j.case_number}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{enumLabel('judgmentType', j.judgment_type)}</td>
                    <td className="px-4 py-3 text-slate-700">{pick(j.presiding_judge_name_so, j.presiding_judge_name_en)}</td>
                    <td className="px-4 py-3">
                      <StatusBadge value={j.status} label={enumLabel('judgmentStatus', j.status)} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                      {j.approved_by_name ? `${j.approved_by_name}` : '—'}
                      {j.approved_at && <span className="block">{formatDateTime(j.approved_at)}</span>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1.5">
                        <GhostButton type="button" onClick={() => setDetail(j)}>
                          <Eye className="h-4 w-4" /> {t('viewDetails')}
                        </GhostButton>
                        {canApprove && j.status === 'draft_pending_signature' && (
                          <PrimaryButton type="button" onClick={() => void onApprove(j)} disabled={approvingId === j.id}>
                            <Stamp className="h-4 w-4" /> {t('approveJudgment')}
                          </PrimaryButton>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {judgments.length === 0 && (
              <p className="flex items-center justify-center gap-2 px-4 py-10 text-center text-sm text-slate-500">
                <Gavel className="h-5 w-5" /> {t('noRecords')}
              </p>
            )}
          </div>
        </Card>
      )}

      {/* Record judgment */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t('recordJudgment')} subtitle={t('judicialExclusivityBanner')} wide>
        <form onSubmit={onSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('caseNumber')} required>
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
              {judges.map((j) => (
                <option key={j.id} value={j.id}>
                  {pick(j.full_name_so, j.full_name_en)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('judgmentType')} required>
            <SelectInput value={form.judgment_type} onChange={(e) => setForm({ ...form, judgment_type: e.target.value })}>
              {['final_judgment', 'interlocutory_order', 'consent_decree', 'dismissal', 'appellate_ruling'].map((s) => (
                <option key={s} value={s}>
                  {enumLabel('judgmentType', s)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <div className="flex items-end pb-1">
            <p className="text-[11px] leading-relaxed text-slate-500">
              {lang === 'so' ? 'Go\'aanku wuxuu ku dhalan doonaa "Qabyo — Ansixin sugaya" ilaa garsoore idman uu ansixiyo.' : 'The judgment starts as "Draft Pending Approval" until an authorized judicial officer approves it.'}
            </p>
          </div>
          <Field label={`${t('judgmentTitle')} (SO)`} required>
            <TextInput value={form.title_so} onChange={(e) => setForm({ ...form, title_so: e.target.value })} required />
          </Field>
          <Field label={`${t('judgmentTitle')} (EN)`} required>
            <TextInput value={form.title_en} onChange={(e) => setForm({ ...form, title_en: e.target.value })} required />
          </Field>
          <Field label={`${t('legalBasis')} (SO)`} required>
            <TextArea value={form.legal_basis_so} onChange={(e) => setForm({ ...form, legal_basis_so: e.target.value })} required rows={3} />
          </Field>
          <Field label={`${t('legalBasis')} (EN)`} required>
            <TextArea value={form.legal_basis_en} onChange={(e) => setForm({ ...form, legal_basis_en: e.target.value })} required rows={3} />
          </Field>
          <Field label={`${t('operativeText')} (SO)`} required className="sm:col-span-2">
            <TextArea value={form.operative_text_so} onChange={(e) => setForm({ ...form, operative_text_so: e.target.value })} required rows={5} />
          </Field>
          <Field label={`${t('operativeText')} (EN)`} required className="sm:col-span-2">
            <TextArea value={form.operative_text_en} onChange={(e) => setForm({ ...form, operative_text_en: e.target.value })} required rows={5} />
          </Field>
          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-gold-500/60 bg-gold-100/40 px-4 py-3 sm:col-span-2">
            <input
              type="checkbox"
              checked={form.declaration}
              onChange={(e) => setForm({ ...form, declaration: e.target.checked })}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#0B1F3A]"
            />
            <span className="text-sm font-medium leading-relaxed text-navy-900">{t('judicialDeclaration')}</span>
          </label>
          <div className="sm:col-span-2">
            <FormActions cancelLabel={t('cancel')} submitLabel={t('recordJudgment')} busy={busy} onCancel={() => setCreateOpen(false)} />
          </div>
        </form>
      </Modal>

      {/* Detail */}
      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail ? `${detail.judgment_number} — DEMO` : ''} wide>
        {detail && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-lg font-bold text-navy-900">{pick(detail.title_so, detail.title_en)}</h3>
              <StatusBadge value={detail.status} label={enumLabel('judgmentStatus', detail.status)} />
              <StatusBadge value={detail.judgment_type} label={enumLabel('judgmentType', detail.judgment_type)} />
            </div>
            <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
              <DetailRow label={t('caseNumber')}>{detail.case_number}</DetailRow>
              <DetailRow label={t('court')}>{pick(detail.court_name_so, detail.court_name_en)}</DetailRow>
              <DetailRow label={lang === 'so' ? 'Garsooraha' : 'Presiding Judge'}>{pick(detail.presiding_judge_name_so, detail.presiding_judge_name_en)}</DetailRow>
              <DetailRow label={t('approvedBy')}>
                {detail.approved_by_name ?? '—'} {detail.approved_at ? `· ${formatDateTime(detail.approved_at)}` : ''}
              </DetailRow>
              <div className="sm:col-span-2">
                <DetailRow label={t('legalBasis')}>{pick(detail.legal_basis_so, detail.legal_basis_en)}</DetailRow>
              </div>
              <div className="sm:col-span-2">
                <div className="rounded-lg border border-navy-100 bg-navy-50 px-4 py-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t('operativeText')}</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-900">{pick(detail.operative_text_so, detail.operative_text_en)}</p>
                </div>
              </div>
            </div>
            <AlertBox kind="info">{t('judicialExclusivityBanner')}</AlertBox>
            {canApprove && detail.status === 'draft_pending_signature' && (
              <div className="flex justify-end">
                <PrimaryButton type="button" onClick={() => void onApprove(detail)} disabled={approvingId === detail.id}>
                  <Stamp className="h-4 w-4" /> {t('approveJudgment')}
                </PrimaryButton>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
