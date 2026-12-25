import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowRightLeft, Globe2, History, Plus, Scale } from 'lucide-react';
import type { Appeal, AppealTransfer, Court, CourtCase, Judgment, SupremeCourtReferral, UserProfile } from '@rcms/shared';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatDateOnly, useLang } from '../lib/i18n.js';
import {
  AlertBox,
  Card,
  DetailRow,
  EmptyState,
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

const APPEAL_STATUSES = ['filed_pending_review', 'admitted', 'under_deliberation', 'decided_upheld', 'decided_modified', 'decided_remanded', 'withdrawn'];
const REFERRAL_STATUSES = ['prepared', 'submitted_external', 'acknowledged_by_registry', 'remanded_external', 'closed_external'];

export default function AppealsPage() {
  const { t, lang, pick, enumLabel } = useLang();
  const { can } = useAuth();
  const toast = useToasts();
  const [tab, setTab] = useState<'appeals' | 'referrals'>('appeals');
  const [appeals, setAppeals] = useState<Appeal[]>([]);
  const [referrals, setReferrals] = useState<SupremeCourtReferral[]>([]);
  const [cases, setCases] = useState<CourtCase[]>([]);
  const [judgments, setJudgments] = useState<Judgment[]>([]);
  const [courts, setCourts] = useState<Court[]>([]);
  const [judges, setJudges] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');

  const [appealOpen, setAppealOpen] = useState(false);
  const [adjudicateTarget, setAdjudicateTarget] = useState<Appeal | null>(null);
  const [transferTarget, setTransferTarget] = useState<Appeal | null>(null);
  const [transferForm, setTransferForm] = useState({ to_court_id: '', reason: '' });
  const [transfers, setTransfers] = useState<AppealTransfer[]>([]);
  const [transferLoading, setTransferLoading] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);
  const [referralOpen, setReferralOpen] = useState(false);
  const [referralTarget, setReferralTarget] = useState<SupremeCourtReferral | null>(null);
  const [busy, setBusy] = useState(false);

  const [appealForm, setAppealForm] = useState({
    original_case_id: '',
    appealed_judgment_id: '',
    appellate_court_id: '',
    appellant_demo: '',
    respondent_demo: '',
    grounds_so: '',
    grounds_en: '',
    assigned_judge_id: '',
    filed_date: new Date().toISOString().slice(0, 10),
  });
  const [adjForm, setAdjForm] = useState({ status: 'admitted', summary_so: '', summary_en: '' });
  const [refForm, setRefForm] = useState({
    appeal_id: '',
    original_case_id: '',
    referring_court_id: '',
    statutory_authorization_ref: '',
    referral_grounds_so: '',
    referral_grounds_en: '',
    external_registry_ref: '',
    transmitted_date: '',
  });
  const [refUpdateForm, setRefUpdateForm] = useState({
    external_status: 'submitted_external',
    external_registry_ref: '',
    transmitted_date: new Date().toISOString().slice(0, 10),
    external_notes: '',
  });

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = statusFilter !== 'all' ? `?status=${statusFilter}` : '';
      const [appealsRes, referralsRes, casesRes, judgmentsRes, courtsRes, judgesRes] = await Promise.all([
        api.appeals(qs),
        api.referrals(),
        api.cases('?limit=200'),
        api.judgments('?status=approved_issued'),
        api.courts(),
        api.judicialOfficers().catch(() => ({ users: [] as UserProfile[] })),
      ]);
      setAppeals(appealsRes.appeals);
      setReferrals(referralsRes.referrals);
      setCases(casesRes.cases);
      setJudgments(judgmentsRes.judgments);
      setCourts(courtsRes.courts);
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

  const localCourts = useMemo(() => courts.filter((c) => c.court_level !== 'supreme_court_external'), [courts]);
  const judgmentsForCase = useMemo(() => judgments.filter((j) => j.case_id === appealForm.original_case_id), [judgments, appealForm.original_case_id]);
  const canFile = can('appeals:file');
  const canAdjudicate = can('appeals:adjudicate');
  const canInitiateReferral = can('appeals:initiate_supreme_referral');
  const canUpdateReferral = can('appeals:update_supreme_referral');

  const courtRank = (level: string) => ({ district_court: 1, regional_court: 2, court_of_appeal: 3, supreme_court_external: 4 }[level] ?? 0);
  const originCourt = useMemo(
    () => courts.find((c) => c.id === cases.find((k) => k.id === appealForm.original_case_id)?.court_id) ?? null,
    [courts, cases, appealForm.original_case_id]
  );
  const selectedAppellateCourt = useMemo(
    () => localCourts.find((c) => c.id === appealForm.appellate_court_id) ?? null,
    [localCourts, appealForm.appellate_court_id]
  );
  const hierarchyValid = Boolean(
    originCourt && selectedAppellateCourt && courtRank(selectedAppellateCourt.court_level) > courtRank(originCourt.court_level)
  );

  const openTransfer = async (appeal: Appeal) => {
    setTransferTarget(appeal);
    setTransferError(null);
    setTransferForm({ to_court_id: '', reason: '' });
    setTransfers([]);
    setTransferLoading(true);
    try {
      const res = await api.appealTransfers(appeal.id);
      setTransfers(res.transfers);
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setTransferLoading(false);
    }
  };

  const submitTransfer = async (e: FormEvent) => {
    e.preventDefault();
    if (!transferTarget) return;
    if (!transferForm.to_court_id) {
      setTransferError(t('receiveCourtInvalid'));
      return;
    }
    if (transferForm.reason.trim().length < 10) {
      setTransferError(t('reasonTooShort'));
      return;
    }
    setTransferError(null);
    setBusy(true);
    try {
      await api.transferAppeal(transferTarget.id, {
        to_court_id: transferForm.to_court_id,
        reason: transferForm.reason.trim(),
      });
      toast.push('success', t('transferSuccess'));
      const res = await api.appealTransfers(transferTarget.id);
      setTransfers(res.transfers);
      setTransferForm({ to_court_id: '', reason: '' });
      await load();
    } catch (err) {
      setTransferError(err instanceof Error ? err.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const onCreateAppeal = async (e: FormEvent) => {
    e.preventDefault();
    if (originCourt && selectedAppellateCourt && !hierarchyValid) {
      toast.push('error', t('hierarchyInvalidMessage'));
      return;
    }
    setBusy(true);
    try {
      const created = await api.createAppeal({
        original_case_id: appealForm.original_case_id,
        appealed_judgment_id: appealForm.appealed_judgment_id,
        appellate_court_id: appealForm.appellate_court_id,
        appellant_demo: appealForm.appellant_demo,
        respondent_demo: appealForm.respondent_demo,
        grounds_so: appealForm.grounds_so,
        grounds_en: appealForm.grounds_en,
        assigned_judge_id: appealForm.assigned_judge_id || null,
        filed_date: appealForm.filed_date,
      });
      toast.push('success', `${lang === 'so' ? 'Racfaanka waa la diiwaangeliyay' : 'Appeal registered'}: ${created.appeal.appeal_number} (DEMO)`);
      setAppealOpen(false);
      await load();
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const onAdjudicate = async (e: FormEvent) => {
    e.preventDefault();
    if (!adjudicateTarget) return;
    setBusy(true);
    try {
      await api.adjudicateAppeal(adjudicateTarget.id, {
        status: adjForm.status,
        appellate_summary_so: adjForm.summary_so || null,
        appellate_summary_en: adjForm.summary_en || null,
      });
      toast.push('success', lang === 'so' ? 'Go\'aanka racfaanka waa la diiwaangeliyay.' : 'Appellate ruling recorded.');
      setAdjudicateTarget(null);
      await load();
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const onCreateReferral = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const created = await api.createReferral({
        appeal_id: refForm.appeal_id || null,
        original_case_id: refForm.original_case_id,
        referring_court_id: refForm.referring_court_id,
        statutory_authorization_ref: refForm.statutory_authorization_ref,
        referral_grounds_so: refForm.referral_grounds_so,
        referral_grounds_en: refForm.referral_grounds_en,
        external_registry_ref: refForm.external_registry_ref || null,
        transmitted_date: refForm.transmitted_date || null,
      });
      toast.push('success', `${lang === 'so' ? 'Gudbinta waa la diyaariyay (la-socod dibadeed)' : 'External referral prepared (tracking only)'}: ${created.referral.referral_number}`);
      setReferralOpen(false);
      await load();
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const onUpdateReferral = async (e: FormEvent) => {
    e.preventDefault();
    if (!referralTarget) return;
    setBusy(true);
    try {
      await api.updateReferral(referralTarget.id, {
        external_status: refUpdateForm.external_status,
        external_registry_ref: refUpdateForm.external_registry_ref || null,
        transmitted_date: refUpdateForm.transmitted_date || null,
        external_notes: refUpdateForm.external_notes || null,
      });
      toast.push('success', lang === 'so' ? 'Xaaladda dibadda waa la cusboonaysiiyay (la-socod keliya).' : 'External tracking status updated.');
      setReferralTarget(null);
      await load();
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={t('appealsTitle')}
        subtitle={t('appealsSubtitle')}
        actions={
          tab === 'appeals' && canFile ? (
            <PrimaryButton onClick={() => setAppealOpen(true)}>
              <Plus className="h-4 w-4" /> {t('registerAppeal')}
            </PrimaryButton>
          ) : tab === 'referrals' && canInitiateReferral ? (
            <PrimaryButton onClick={() => setReferralOpen(true)}>
              <Plus className="h-4 w-4" /> {t('newReferral')}
            </PrimaryButton>
          ) : undefined
        }
      />

      <AlertBox kind="info">{t('supremeCourtNotice')}</AlertBox>
      {error && (
        <div className="mt-4">
          <AlertBox kind="error">{error}</AlertBox>
        </div>
      )}

      <div className="mt-5 flex flex-wrap gap-2">
        <button
          onClick={() => setTab('appeals')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${tab === 'appeals' ? 'bg-navy-900 text-white shadow' : 'border border-slate-300 bg-white text-slate-700 hover:border-navy-700'}`}
        >
          <Scale className="h-4 w-4" /> {lang === 'so' ? 'Racfaannada' : 'Appeals'} ({appeals.length})
        </button>
        <button
          onClick={() => setTab('referrals')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${tab === 'referrals' ? 'bg-navy-900 text-white shadow' : 'border border-slate-300 bg-white text-slate-700 hover:border-navy-700'}`}
        >
          <Globe2 className="h-4 w-4" /> {t('referralsTitle')} ({referrals.length})
        </button>
      </div>

      {loading ? (
        <Spinner />
      ) : tab === 'appeals' ? (
        <>
          <Card className="mt-5 p-4">
            <Field label={t('status')}>
              <SelectInput value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="max-w-[280px]">
                <option value="all">{t('all')}</option>
                {APPEAL_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {enumLabel('appealStatus', s)}
                  </option>
                ))}
              </SelectInput>
            </Field>
          </Card>
          <Card className="mt-4 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-sm">
                <thead className="bg-navy-900 text-white">
                  <tr>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('appealNumber')}</th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{lang === 'so' ? 'Kiiska Asalka' : 'Original Case'}</th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('originatingCourt')} → {t('appellateCourt')}</th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{lang === 'so' ? 'Dhinacyada (DEMO)' : 'Parties (DEMO)'}</th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('status')}</th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('fileDate')}</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide">{t('actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {appeals.map((a) => (
                    <tr key={a.id} className="border-b border-slate-100 align-top hover:bg-slate-50">
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="font-mono text-xs font-bold text-navy-900">{a.appeal_number}</span>
                        <span className="block font-mono text-[11px] text-slate-400">{a.appealed_judgment_number}</span>
                      </td>
                      <td className="max-w-[270px] px-4 py-3">
                        <span className="font-mono text-xs font-semibold">{a.original_case_number}</span>
                        <span className="block truncate text-xs text-slate-500">{pick(a.original_case_title_so, a.original_case_title_en)}</span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {pick(a.originating_court_name_so, a.originating_court_name_en)}
                        <span className="block font-semibold text-navy-800">→ {pick(a.appellate_court_name_so, a.appellate_court_name_en)}</span>
                      </td>
                      <td className="max-w-[220px] px-4 py-3 text-xs text-slate-600">
                        <span className="block truncate">{a.appellant_demo}</span>
                        <span className="block truncate text-slate-400">vs {a.respondent_demo}</span>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge value={a.status} label={enumLabel('appealStatus', a.status)} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{formatDateOnly(a.filed_date)}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex flex-wrap justify-end gap-2">
                          {canAdjudicate && (
                            <GhostButton
                              type="button"
                              onClick={() => {
                                setAdjudicateTarget(a);
                                setAdjForm({ status: a.status === 'filed_pending_review' ? 'admitted' : a.status, summary_so: a.appellate_summary_so ?? '', summary_en: a.appellate_summary_en ?? '' });
                              }}
                            >
                              {t('recordAppellateDecision')}
                            </GhostButton>
                          )}
                          {canAdjudicate && !a.status.startsWith('decided_') && a.status !== 'withdrawn' && (
                            <GhostButton type="button" onClick={() => void openTransfer(a)}>
                              <ArrowRightLeft className="h-4 w-4" /> {t('transferAppeal')}
                            </GhostButton>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {appeals.length === 0 && <p className="px-4 py-10 text-center text-sm text-slate-500">{t('noRecords')}</p>}
            </div>
          </Card>
        </>
      ) : (
        <Card className="mt-5 overflow-hidden">
          <div className="border-b-2 border-dashed border-navy-900/30 bg-navy-50 px-5 py-3">
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-navy-900">
              <Globe2 className="h-4 w-4" /> {t('externalBodyBadge')}
              <span className="text-xs font-normal text-red-700">{t('externalControlledFalse')}</span>
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[940px] text-left text-sm">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{lang === 'so' ? 'Lambarka Gudbinta' : 'Referral No.'}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('statutoryRef')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('referralGrounds')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('externalRegistryRef')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('status')} ({lang === 'so' ? 'dibadda' : 'external'})</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide">{t('actions')}</th>
                </tr>
              </thead>
              <tbody>
                {referrals.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100 align-top hover:bg-slate-50">
                    <td className="whitespace-nowrap px-4 py-3">
                      <span className="font-mono text-xs font-bold text-navy-900">{r.referral_number}</span>
                      <span className="block text-[11px] text-slate-400">{r.original_case_number}</span>
                    </td>
                    <td className="max-w-[220px] px-4 py-3 text-xs text-slate-600">{r.statutory_authorization_ref}</td>
                    <td className="max-w-[300px] px-4 py-3 text-xs text-slate-600">
                      <span className="line-clamp-2">{pick(r.referral_grounds_so, r.referral_grounds_en)}</span>
                      {r.external_notes && <span className="mt-1 block truncate italic text-slate-400">{r.external_notes}</span>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">{r.external_registry_ref ?? '—'}</td>
                    <td className="px-4 py-3">
                      <StatusBadge value={r.external_status} label={enumLabel('referralStatus', r.external_status)} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canUpdateReferral && (
                        <GhostButton
                          type="button"
                          onClick={() => {
                            setReferralTarget(r);
                            setRefUpdateForm({
                              external_status: r.external_status,
                              external_registry_ref: r.external_registry_ref ?? '',
                              transmitted_date: r.transmitted_date ?? new Date().toISOString().slice(0, 10),
                              external_notes: r.external_notes ?? '',
                            });
                          }}
                        >
                          {lang === 'so' ? 'Cusboonaysii La-socodka' : 'Update Tracking'}
                        </GhostButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {referrals.length === 0 && <p className="px-4 py-10 text-center text-sm text-slate-500">{t('noRecords')}</p>}
          </div>
        </Card>
      )}

      {/* Create appeal */}
      <Modal open={appealOpen} onClose={() => setAppealOpen(false)} title={t('registerAppeal')} subtitle={lang === 'so' ? 'Maxkamadda racfaanka waa inay ka sarreysaa tan asaasiga ah (server ayaa hubiya).' : 'The appellate tier must rank above the originating court (server-enforced).'} wide>
        <form onSubmit={onCreateAppeal} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <AlertBox kind="warning">{t('supremeCourtRestriction')}</AlertBox>
          </div>
          <Field label={t('originalCase')} required>
            <SelectInput value={appealForm.original_case_id} onChange={(e) => setAppealForm({ ...appealForm, original_case_id: e.target.value, appealed_judgment_id: '' })} required>
              <option value="">{lang === 'so' ? '— Dooro kiiska asalka —' : '— Select original case —'}</option>
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.case_number} — {pick(c.title_so, c.title_en)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('appealedJudgment')} required>
            <SelectInput value={appealForm.appealed_judgment_id} onChange={(e) => setAppealForm({ ...appealForm, appealed_judgment_id: e.target.value })} required disabled={!appealForm.original_case_id}>
              <option value="">{lang === 'so' ? '— Dooro go\'aan la ansixiyay —' : '— Select approved judgment —'}</option>
              {judgmentsForCase.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.judgment_number} — {pick(j.title_so, j.title_en)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('appellateCourt')} required hint={t('hierarchyValidation')}>
            <SelectInput value={appealForm.appellate_court_id} onChange={(e) => setAppealForm({ ...appealForm, appellate_court_id: e.target.value })} required>
              <option value="">{lang === 'so' ? '— Dooro maxkamadda racfaanka —' : '— Select appellate court —'}</option>
              {localCourts.map((c) => (
                <option key={c.id} value={c.id}>
                  {pick(c.name_so, c.name_en)} — {enumLabel('courtLevel', c.court_level)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={lang === 'so' ? 'Garsooraha Racfaanka' : 'Appellate Judge'}>
            <SelectInput value={appealForm.assigned_judge_id} onChange={(e) => setAppealForm({ ...appealForm, assigned_judge_id: e.target.value })}>
              <option value="">{lang === 'so' ? '— Aan loo xilsaarin —' : '— Unassigned —'}</option>
              {judges.map((j) => (
                <option key={j.id} value={j.id}>
                  {pick(j.full_name_so, j.full_name_en)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('appellant')} required hint="DEMO">
            <TextInput value={appealForm.appellant_demo} onChange={(e) => setAppealForm({ ...appealForm, appellant_demo: e.target.value })} required />
          </Field>
          <Field label={t('respondent')} required hint="DEMO">
            <TextInput value={appealForm.respondent_demo} onChange={(e) => setAppealForm({ ...appealForm, respondent_demo: e.target.value })} required />
          </Field>
          <Field label={t('fileDate')} required>
            <TextInput type="date" value={appealForm.filed_date} onChange={(e) => setAppealForm({ ...appealForm, filed_date: e.target.value })} required />
          </Field>
          <Field label={`${t('groundsOfAppeal')} (SO)`} required className="sm:col-span-2">
            <TextArea value={appealForm.grounds_so} onChange={(e) => setAppealForm({ ...appealForm, grounds_so: e.target.value })} required rows={3} />
          </Field>
          <Field label={`${t('groundsOfAppeal')} (EN)`} required className="sm:col-span-2">
            <TextArea value={appealForm.grounds_en} onChange={(e) => setAppealForm({ ...appealForm, grounds_en: e.target.value })} required rows={3} />
          </Field>
          <div className="sm:col-span-2">
            {originCourt && selectedAppellateCourt ? (
              hierarchyValid ? (
                <p className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
                  <Scale className="h-4 w-4" /> {t('hierarchyValid')}: {enumLabel('courtLevel', originCourt.court_level)} →{' '}
                  {enumLabel('courtLevel', selectedAppellateCourt.court_level)}
                </p>
              ) : (
                <AlertBox kind="warning">
                  {t('hierarchyInvalidMessage')} ({enumLabel('courtLevel', originCourt.court_level)} →{' '}
                  {enumLabel('courtLevel', selectedAppellateCourt.court_level)})
                </AlertBox>
              )
            ) : null}
          </div>
          <div className="sm:col-span-2">
            <FormActions
              cancelLabel={t('cancel')}
              submitLabel={t('registerAppeal')}
              busy={busy}
              onCancel={() => setAppealOpen(false)}
            />
            {originCourt && selectedAppellateCourt && !hierarchyValid && (
              <p className="mt-2 text-right text-[11px] font-semibold text-red-700">{t('hierarchyInvalidMessage')}</p>
            )}
          </div>
        </form>
      </Modal>

      {/* Transfer appeal */}
      <Modal
        open={Boolean(transferTarget)}
        onClose={() => setTransferTarget(null)}
        title={`${t('transferAppeal')} — ${transferTarget?.appeal_number ?? ''}`}
        subtitle={t('hierarchyValidation')}
        wide
      >
        {transferTarget && (
          <div className="space-y-5">
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <DetailRow label={t('originalCase')}>
                {transferTarget.original_case_number} — {pick(transferTarget.original_case_title_so, transferTarget.original_case_title_en)}
              </DetailRow>
              <DetailRow label={t('appellateCourt')}>{pick(transferTarget.appellate_court_name_so, transferTarget.appellate_court_name_en)}</DetailRow>
              <DetailRow label={t('appealedJudgment')}>{transferTarget.appealed_judgment_number}</DetailRow>
              <DetailRow label={t('status')}>
                <StatusBadge value={transferTarget.status} label={enumLabel('appealStatus', transferTarget.status)} />
              </DetailRow>
            </dl>

            <AlertBox kind="warning">{t('supremeCourtRestriction')}</AlertBox>

            <form onSubmit={submitTransfer} className="space-y-4">
              <Field label={t('transferTo')} required>
                <SelectInput
                  value={transferForm.to_court_id}
                  onChange={(e) => setTransferForm({ ...transferForm, to_court_id: e.target.value })}
                  required
                >
                  <option value="">{t('selectPlaceholder')}</option>
                  {localCourts
                    .filter((c) => c.id !== transferTarget.appellate_court_id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {pick(c.name_so, c.name_en)} — {enumLabel('courtLevel', c.court_level)}
                      </option>
                    ))}
                </SelectInput>
              </Field>
              <Field label={t('transferReason')} required hint={t('workflowReasonNote')}>
                <TextArea
                  value={transferForm.reason}
                  onChange={(e) => setTransferForm({ ...transferForm, reason: e.target.value })}
                  rows={3}
                  required
                />
              </Field>
              {transferError && <AlertBox kind="error">{transferError}</AlertBox>}
              <div className="flex items-center justify-end gap-2">
                <GhostButton type="button" onClick={() => setTransferTarget(null)}>
                  {t('cancel')}
                </GhostButton>
                <PrimaryButton type="submit" disabled={busy || transferForm.reason.trim().length < 10}>
                  <ArrowRightLeft className="h-4 w-4" /> {t('transferAppeal')}
                </PrimaryButton>
              </div>
            </form>

            <section>
              <h4 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <History className="h-4 w-4" /> {t('transferHistory')}
              </h4>
              {transferLoading ? (
                <Spinner />
              ) : transfers.length === 0 ? (
                <EmptyState message={t('noTransferHistory')} />
              ) : (
                <ul className="space-y-2">
                  {transfers.map((tr) => (
                    <li key={tr.id} className="rounded-lg border border-slate-200 px-3 py-2">
                      <p className="text-sm font-medium text-navy-900">
                        {pick(tr.from_court_name_so, tr.from_court_name_en)} → {pick(tr.to_court_name_so, tr.to_court_name_en)}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {t('transferredBy')}: {pick(tr.transferred_by_name_so, tr.transferred_by_name_en)} · {formatDateOnly(tr.transferred_at)}
                      </p>
                      <p className="mt-1 text-xs text-slate-700">“{tr.reason}”</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </Modal>

      {/* Adjudicate */}
      <Modal open={!!adjudicateTarget} onClose={() => setAdjudicateTarget(null)} title={`${t('recordAppellateDecision')} — ${adjudicateTarget?.appeal_number ?? ''}`} wide>
        <form onSubmit={onAdjudicate} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('status')} required>
            <SelectInput value={adjForm.status} onChange={(e) => setAdjForm({ ...adjForm, status: e.target.value })}>
              {['admitted', 'under_deliberation', 'decided_upheld', 'decided_modified', 'decided_remanded', 'withdrawn'].map((s) => (
                <option key={s} value={s}>
                  {enumLabel('appealStatus', s)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <div className="flex items-end">
            <p className="text-[11px] leading-relaxed text-slate-500">{lang === 'so' ? 'Go\'aanka racfaanka waxaa diiwaangeliya garsoore idman oo keliya. Nidaamku go\'aan ma gaadho.' : 'Appellate rulings are entered only by authorized judicial officers. The system makes no decisions.'}</p>
          </div>
          <Field label={`${lang === 'so' ? 'Soo-koobidda Racfaanka' : 'Appellate Summary'} (SO)`} className="sm:col-span-2">
            <TextArea value={adjForm.summary_so} onChange={(e) => setAdjForm({ ...adjForm, summary_so: e.target.value })} rows={4} />
          </Field>
          <Field label={`${lang === 'so' ? 'Soo-koobidda Racfaanka' : 'Appellate Summary'} (EN)`} className="sm:col-span-2">
            <TextArea value={adjForm.summary_en} onChange={(e) => setAdjForm({ ...adjForm, summary_en: e.target.value })} rows={4} />
          </Field>
          <div className="sm:col-span-2">
            <FormActions cancelLabel={t('cancel')} submitLabel={t('recordAppellateDecision')} busy={busy} onCancel={() => setAdjudicateTarget(null)} />
          </div>
        </form>
      </Modal>

      {/* Create referral */}
      <Modal open={referralOpen} onClose={() => setReferralOpen(false)} title={t('newReferral')} subtitle={t('supremeCourtNotice')} wide>
        <form onSubmit={onCreateReferral} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('caseNumber')} required>
            <SelectInput value={refForm.original_case_id} onChange={(e) => setRefForm({ ...refForm, original_case_id: e.target.value })} required>
              <option value="">{lang === 'so' ? '— Dooro kiis —' : '— Select case —'}</option>
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.case_number} — {pick(c.title_so, c.title_en)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={lang === 'so' ? 'Racfaanka la Xidhiidha (ikhtiyaar)' : 'Linked Appeal (optional)'}>
            <SelectInput value={refForm.appeal_id} onChange={(e) => setRefForm({ ...refForm, appeal_id: e.target.value })}>
              <option value="">{lang === 'so' ? '— Midna —' : '— None —'}</option>
              {appeals.filter((a) => !refForm.original_case_id || a.original_case_id === refForm.original_case_id).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.appeal_number}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={lang === 'so' ? 'Maxkamadda Gudbinaysa (Gobolka)' : 'Referring Court (Regional)'} required>
            <SelectInput value={refForm.referring_court_id} onChange={(e) => setRefForm({ ...refForm, referring_court_id: e.target.value })} required>
              <option value="">{lang === 'so' ? '— Dooro —' : '— Select —'}</option>
              {localCourts.map((c) => (
                <option key={c.id} value={c.id}>
                  {pick(c.name_so, c.name_en)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('statutoryRef')} required hint="DEMO reference e.g. Qodobka 62 (Tusaale)">
            <TextInput value={refForm.statutory_authorization_ref} onChange={(e) => setRefForm({ ...refForm, statutory_authorization_ref: e.target.value })} required />
          </Field>
          <Field label={`${t('referralGrounds')} (SO)`} required className="sm:col-span-2">
            <TextArea value={refForm.referral_grounds_so} onChange={(e) => setRefForm({ ...refForm, referral_grounds_so: e.target.value })} required rows={3} />
          </Field>
          <Field label={`${t('referralGrounds')} (EN)`} required className="sm:col-span-2">
            <TextArea value={refForm.referral_grounds_en} onChange={(e) => setRefForm({ ...refForm, referral_grounds_en: e.target.value })} required rows={3} />
          </Field>
          <Field label={t('externalRegistryRef')}>
            <TextInput value={refForm.external_registry_ref} onChange={(e) => setRefForm({ ...refForm, external_registry_ref: e.target.value })} placeholder="EXT-REG-DEMO-…" />
          </Field>
          <Field label={lang === 'so' ? 'Taariikhda Gudbinta' : 'Transmitted Date'}>
            <TextInput type="date" value={refForm.transmitted_date} onChange={(e) => setRefForm({ ...refForm, transmitted_date: e.target.value })} />
          </Field>
          <div className="sm:col-span-2">
            <FormActions cancelLabel={t('cancel')} submitLabel={t('newReferral')} busy={busy} onCancel={() => setReferralOpen(false)} />
          </div>
        </form>
      </Modal>

      {/* Update referral tracking */}
      <Modal open={!!referralTarget} onClose={() => setReferralTarget(null)} title={`${lang === 'so' ? 'La-socodka Dibadda' : 'External Tracking'} — ${referralTarget?.referral_number ?? ''}`} subtitle={t('externalControlledFalse')}>
        <form onSubmit={onUpdateReferral} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={`${t('status')} (${lang === 'so' ? 'dibadda' : 'external'})`} required>
            <SelectInput value={refUpdateForm.external_status} onChange={(e) => setRefUpdateForm({ ...refUpdateForm, external_status: e.target.value })}>
              {REFERRAL_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {enumLabel('referralStatus', s)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={lang === 'so' ? 'Taariikhda Gudbinta' : 'Transmitted Date'}>
            <TextInput type="date" value={refUpdateForm.transmitted_date} onChange={(e) => setRefUpdateForm({ ...refUpdateForm, transmitted_date: e.target.value })} />
          </Field>
          <Field label={t('externalRegistryRef')}>
            <TextInput value={refUpdateForm.external_registry_ref} onChange={(e) => setRefUpdateForm({ ...refUpdateForm, external_registry_ref: e.target.value })} />
          </Field>
          <div className="flex items-end">
            <p className="text-[11px] leading-relaxed text-slate-500">{lang === 'so' ? 'Waxaad cusboonaysiin kartaa oo keliya goobaha la-socodka dibadda. Asalka gudbintu waa mid aan la beddeli karin.' : 'Only external tracking fields can be updated. Referral origin is immutable.'}</p>
          </div>
          <Field label={lang === 'so' ? 'Qoraalka Dibadda' : 'External Notes'} className="sm:col-span-2">
            <TextArea value={refUpdateForm.external_notes} onChange={(e) => setRefUpdateForm({ ...refUpdateForm, external_notes: e.target.value })} rows={3} />
          </Field>
          <div className="sm:col-span-2">
            <FormActions cancelLabel={t('cancel')} submitLabel={t('save')} busy={busy} onCancel={() => setReferralTarget(null)} />
          </div>
        </form>
      </Modal>
    </div>
  );
}

function setFormSafe(
  setter: React.Dispatch<React.SetStateAction<{ filed_date: string } & Record<string, string>>>,
  prev: { filed_date: string } & Record<string, string>,
  key: string,
  value: string
) {
  setter({ ...prev, [key]: value } as { filed_date: string } & Record<string, string>);
}
