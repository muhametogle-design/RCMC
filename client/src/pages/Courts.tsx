import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Building2, Globe2, Pencil, Plus, Scale } from 'lucide-react';
import type { Court, SupremeCourtReferral } from '@rcms/shared';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { useLang } from '../lib/i18n.js';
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
  TextInput,
  useToasts,
} from '../components/ui.js';

export default function CourtsPage() {
  const { t, lang, pick, enumLabel } = useLang();
  const { can } = useAuth();
  const toast = useToasts();
  const [courts, setCourts] = useState<Court[]>([]);
  const [referrals, setReferrals] = useState<SupremeCourtReferral[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'local' | 'supreme'>('local');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Court | null>(null);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    code: '',
    name_so: '',
    name_en: '',
    court_level: 'district_court',
    district: '',
    location: '',
    presiding_officer_demo: '',
  });

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [courtsRes, referralsRes] = await Promise.all([api.courts(), api.referrals()]);
      setCourts(courtsRes.courts);
      setReferrals(referralsRes.referrals);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const localCourts = useMemo(() => courts.filter((c) => c.court_level !== 'supreme_court_external'), [courts]);
  const supremeCourt = useMemo(() => courts.find((c) => c.court_level === 'supreme_court_external'), [courts]);
  const canManage = can('courts:manage_local');

  const openCreate = () => {
    setEditing(null);
    setForm({ code: '', name_so: '', name_en: '', court_level: 'district_court', district: '', location: '', presiding_officer_demo: '' });
    setModalOpen(true);
  };

  const openEdit = (court: Court) => {
    setEditing(court);
    setForm({
      code: court.code,
      name_so: court.name_so,
      name_en: court.name_en,
      court_level: court.court_level,
      district: court.district,
      location: court.location,
      presiding_officer_demo: court.presiding_officer_demo,
    });
    setModalOpen(true);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (editing) {
        await api.updateCourt(editing.id, {
          name_so: form.name_so,
          name_en: form.name_en,
          district: form.district,
          location: form.location,
          presiding_officer_demo: form.presiding_officer_demo,
        });
        toast.push('success', lang === 'so' ? 'Maxkamadda waa la cusboonaysiiyay.' : 'Court updated successfully.');
      } else {
        await api.createCourt(form);
        toast.push('success', lang === 'so' ? 'Maxkamad cusub waa la diiwaangeliyay (DEMO).' : 'Local court registered (DEMO).');
      }
      setModalOpen(false);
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
        title={t('courtsTitle')}
        subtitle={t('courtsSubtitle')}
        actions={
          canManage ? (
            <PrimaryButton onClick={openCreate}>
              <Plus className="h-4 w-4" /> {t('addCourt')}
            </PrimaryButton>
          ) : undefined
        }
      />

      <AlertBox kind="info">{t('supremeCourtNotice')}</AlertBox>

      <div className="mt-5 flex flex-wrap gap-2" role="tablist">
        <button
          onClick={() => setTab('local')}
          className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${tab === 'local' ? 'bg-navy-900 text-white shadow' : 'border border-slate-300 bg-white text-slate-700 hover:border-navy-700'}`}
        >
          <span className="inline-flex items-center gap-2">
            <Building2 className="h-4 w-4" /> {t('localCourtsTab')} ({localCourts.length})
          </span>
        </button>
        <button
          onClick={() => setTab('supreme')}
          className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${tab === 'supreme' ? 'bg-navy-900 text-white shadow' : 'border border-slate-300 bg-white text-slate-700 hover:border-navy-700'}`}
        >
          <span className="inline-flex items-center gap-2">
            <Globe2 className="h-4 w-4" /> {t('supremeReferralTab')} ({referrals.length})
          </span>
        </button>
      </div>

      {error && (
        <div className="mt-4">
          <AlertBox kind="error">{error}</AlertBox>
        </div>
      )}

      {loading ? (
        <Spinner />
      ) : tab === 'local' ? (
        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {localCourts.map((court) => (
            <Card key={court.id} className="flex flex-col p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy-900 text-gold-400">
                  <Building2 className="h-5 w-5" />
                </div>
                <StatusBadge value={court.status} label={enumLabel('courtLevel', court.court_level)} />
              </div>
              <h3 className="mt-3 font-display text-[17px] font-bold leading-snug text-navy-900">{pick(court.name_so, court.name_en)}</h3>
              <p className="mt-0.5 text-xs font-semibold tracking-wide text-gold-600">{court.code} · DEMO</p>
              <dl className="mt-3 space-y-1.5 text-sm text-slate-600">
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">{t('district')}</dt>
                  <dd className="font-medium text-slate-800">{court.district}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">{t('court')}</dt>
                  <dd className="text-right font-medium text-slate-800">{court.location}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">{t('presidingOfficer')}</dt>
                  <dd className="text-right font-medium text-slate-800">{court.presiding_officer_demo}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">{t('activeCases')}</dt>
                  <dd className="font-semibold text-navy-900">{court.active_cases_count ?? 0}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">{t('staffCount')}</dt>
                  <dd className="font-semibold text-navy-900">{court.staff_count ?? 0}</dd>
                </div>
              </dl>
              {canManage && (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <GhostButton onClick={() => openEdit(court)} className="w-full">
                    <Pencil className="h-4 w-4" /> {t('edit')}
                  </GhostButton>
                </div>
              )}
            </Card>
          ))}
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          {supremeCourt && (
            <Card className="border-2 border-dashed border-navy-900/40 bg-navy-50/60 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-gold-400">
                    <Scale className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-lg font-bold text-navy-900">{pick(supremeCourt.name_so, supremeCourt.name_en)}</h3>
                      <StatusBadge value="external_tracking_only" label={t('externalBodyBadge')} />
                    </div>
                    <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-600">
                      {lang === 'so'
                        ? 'Hay\'ad qaran oo dibadda ah. Maamulka Gobolka Sool ma maamulo, mana wax-ka-beddelin karo Maxkamadda Sare. Nidaamku wuxuu diiwaangeliyaa oo keliya gudbinta sharciga ah iyo la-socodka xaaladda dibadda.'
                        : 'An external national body. Sool regional administration neither manages nor edits the National Supreme Court. This system records only authorized transmissions and external tracking status.'}
                    </p>
                    <p className="mt-2 text-xs font-semibold text-red-700">{t('externalControlledFalse')} — controlled_by_regional_admin = FALSE</p>
                  </div>
                </div>
                <span className="rounded bg-navy-900 px-2.5 py-1 font-mono text-xs font-bold text-white">{supremeCourt.code} · READ-ONLY</span>
              </div>
            </Card>
          )}

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-navy-900 text-white">
                  <tr>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('referralGrounds')}</th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{lang === 'so' ? 'Kiiska Asalka' : 'Original Case'}</th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('status')}</th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('externalRegistryRef')}</th>
                  </tr>
                </thead>
                <tbody>
                  {referrals.map((r) => (
                    <tr key={r.id} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <span className="font-mono text-xs font-bold text-navy-900">{r.referral_number}</span>
                        <span className="block max-w-[340px] truncate text-xs text-slate-500" title={pick(r.referral_grounds_so, r.referral_grounds_en)}>
                          {pick(r.referral_grounds_so, r.referral_grounds_en)}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">{r.original_case_number}</td>
                      <td className="px-4 py-3">
                        <StatusBadge value={r.external_status} label={enumLabel('referralStatus', r.external_status)} />
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">{r.external_registry_ref ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {referrals.length === 0 && <p className="px-4 py-8 text-center text-sm text-slate-500">{t('noRecords')}</p>}
            </div>
          </Card>
          <p className="text-xs text-slate-500">
            {lang === 'so'
              ? 'Si aad u diiwaangeliso gudbin cusub, u tag Maamulka Racfaannada → Gudbinta Maxkamadda Sare.'
              : 'To log a new referral, go to Appeals Management → Supreme Court Referrals.'}
          </p>
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? t('edit') + ' — ' + editing.code : t('addCourt')}
        subtitle={lang === 'so' ? 'Maxkamadaha gobolka oo keliya. Maxkamadda Sare waa dibadda (read-only).' : 'Regional courts only. The Supreme Court is external (read-only).'}
      >
        <form onSubmit={onSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {!editing && (
            <>
              <Field label={t('courtCode')} required>
                <TextInput value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="e.g. DC-XX" required />
              </Field>
              <Field label={t('courtLevel')} required>
                <SelectInput value={form.court_level} onChange={(e) => setForm({ ...form, court_level: e.target.value })}>
                  <option value="district_court">{enumLabel('courtLevel', 'district_court')}</option>
                  <option value="regional_court">{enumLabel('courtLevel', 'regional_court')}</option>
                  <option value="court_of_appeal">{enumLabel('courtLevel', 'court_of_appeal')}</option>
                </SelectInput>
              </Field>
            </>
          )}
          <Field label={t('courtNameSo')} required className="sm:col-span-2">
            <TextInput value={form.name_so} onChange={(e) => setForm({ ...form, name_so: e.target.value })} required />
          </Field>
          <Field label={t('courtNameEn')} required className="sm:col-span-2">
            <TextInput value={form.name_en} onChange={(e) => setForm({ ...form, name_en: e.target.value })} required />
          </Field>
          <Field label={t('district')} required>
            <TextInput value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} required />
          </Field>
          <Field label={t('court')} required>
            <TextInput value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} required />
          </Field>
          <Field label={t('presidingOfficer')} className="sm:col-span-2" hint="DEMO DATA — fictitious placeholder name only">
            <TextInput value={form.presiding_officer_demo} onChange={(e) => setForm({ ...form, presiding_officer_demo: e.target.value })} />
          </Field>
          <div className="sm:col-span-2">
            <FormActions cancelLabel={t('cancel')} submitLabel={editing ? t('save') : t('create')} busy={busy} onCancel={() => setModalOpen(false)} />
          </div>
        </form>
      </Modal>
    </div>
  );
}
