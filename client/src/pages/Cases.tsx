import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Download, Eye, FilePlus2, KeyRound, Lock, Plus, Search, ShieldCheck, Trash2, Upload } from 'lucide-react';
import type { CaseDocument, Court, CourtCase, UserProfile } from '@rcms/shared';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatDateOnly, formatDateTime, useLang } from '../lib/i18n.js';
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

interface CaseDetailData {
  kase: CourtCase;
  documents: CaseDocument[];
  confidentialAccess: Array<{
    id: string;
    user_id: string;
    user_full_name_en: string;
    user_full_name_so: string;
    user_role: string;
    granted_by_name: string;
    reason: string;
    granted_at: string;
    revoked_at: string | null;
  }>;
}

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

export default function CasesPage() {
  const { t, lang, pick, enumLabel } = useLang();
  const { user, can } = useAuth();
  const toast = useToasts();
  const [cases, setCases] = useState<CourtCase[]>([]);
  const [hiddenCount, setHiddenCount] = useState(0);
  const [courts, setCourts] = useState<Court[]>([]);
  const [judges, setJudges] = useState<UserProfile[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [confFilter, setConfFilter] = useState('all');
  const [courtFilter, setCourtFilter] = useState('all');

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);

  const [detail, setDetail] = useState<CaseDetailData | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [uploadTitleSo, setUploadTitleSo] = useState('');
  const [uploadTitleEn, setUploadTitleEn] = useState('');
  const [uploadType, setUploadType] = useState('case_filing');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [grantUserId, setGrantUserId] = useState('');
  const [grantReason, setGrantReason] = useState('');
  const [verifyResult, setVerifyResult] = useState<Record<string, string>>({});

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
      if (can('users:view')) {
        const usersRes = await api.users();
        setAllUsers(usersRes.users);
      }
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

  const openDetail = async (id: string) => {
    setDetailLoading(true);
    try {
      const res = await api.caseDetail(id);
      setDetail({
        kase: res.case,
        documents: res.documents,
        confidentialAccess: res.confidentialAccess as CaseDetailData['confidentialAccess'],
      });
      setVerifyResult({});
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setDetailLoading(false);
    }
  };

  const onCreate = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const created = await api.createCase({
        ...form,
        court_id: form.court_id,
        assigned_judge_id: form.assigned_judge_id || null,
        legal_notes: form.legal_notes || null,
      });
      toast.push('success', `${lang === 'so' ? 'Kiis cusub waa la diiwaangeliyay' : 'Case registered'}: ${created.case.case_number} (DEMO)`);
      setCreateOpen(false);
      setForm(emptyForm);
      await load();
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const onUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !uploadFile) return;
    setUploadBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('case_id', detail.kase.id);
      fd.append('title_so', uploadTitleSo || uploadFile.name);
      fd.append('title_en', uploadTitleEn || uploadFile.name);
      fd.append('document_type', uploadType);
      const res = await api.uploadDocument(fd);
      toast.push('success', `${lang === 'so' ? 'Dukumentigu waa la kaydiyay si sugan' : 'Document stored securely'} — SHA-256: ${res.document.sha256_hash.slice(0, 16)}…`);
      setUploadFile(null);
      setUploadTitleSo('');
      setUploadTitleEn('');
      await openDetail(detail.kase.id);
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : t('errorOccurred'));
    } finally {
      setUploadBusy(false);
    }
  };

  const onDownload = async (doc: CaseDocument) => {
    try {
      await api.downloadDocument(doc.id, doc.original_filename);
      toast.push('info', lang === 'so' ? 'Soo-dejinta waxaa lagu qoray Diiwaanka Hubinta.' : 'This download has been written to the Audit Log.');
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : t('errorOccurred'));
    }
  };

  const onVerify = async (doc: CaseDocument) => {
    try {
      const res = await api.verifyDocument(doc.id);
      setVerifyResult((prev) => ({
        ...prev,
        [doc.id]: res.valid
          ? t('integrityValid')
          : res.exists
            ? t('integrityInvalid')
            : lang === 'so'
              ? 'Faylku server-ka kuma jiro!'
              : 'Stored file is missing on the server!',
      }));
      toast.push(res.valid ? 'success' : 'error', res.valid ? t('integrityValid') : t('integrityInvalid'));
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : t('errorOccurred'));
    }
  };

  const onGrant = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !grantUserId) return;
    try {
      await api.grantCaseAccess(detail.kase.id, { user_id: grantUserId, reason: grantReason });
      toast.push('success', lang === 'so' ? 'Fasaxa kiiska waa la bixiyay.' : 'Confidential case access granted.');
      setGrantUserId('');
      setGrantReason('');
      await openDetail(detail.kase.id);
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : t('errorOccurred'));
    }
  };

  const onRevoke = async (userId: string) => {
    if (!detail) return;
    if (!window.confirm(lang === 'so' ? 'Ma hubtaa inaad ka-noqoto fasaxan?' : 'Confirm revoking this access grant?')) return;
    try {
      await api.revokeCaseAccess(detail.kase.id, userId);
      toast.push('success', lang === 'so' ? 'Fasaxa waa la ka-noqday.' : 'Access grant revoked.');
      await openDetail(detail.kase.id);
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : t('errorOccurred'));
    }
  };

  const detailPrivileged = useMemo(() => {
    if (!detail || !user) return false;
    if (detail.kase.confidentiality_level === 'public_record') return true;
    return Boolean((detail.kase as unknown as { has_confidential_access?: boolean }).has_confidential_access);
  }, [detail, user]);

  return (
    <div>
      <PageHeader
        title={t('casesTitle')}
        subtitle={t('casesSubtitle')}
        actions={
          canCreate ? (
            <PrimaryButton onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> {t('registerCase')}
            </PrimaryButton>
          ) : undefined
        }
      />

      <AlertBox kind="warning">
        {lang === 'so'
          ? 'Kiisaska qarsoon (confidential) si toos ah ayaa looga qariyay liiska marka aadan fasaxa u lahayn. Kiisaska xaddidan (restricted) waxaa la arki karaa metadata-kooda, balse xogtooda xasaasiga ah waa la qariyay.'
          : 'Confidential (sealed) cases are excluded from this list unless you are privileged for them. Restricted cases show metadata only — sensitive fields are redacted.'}
        {hiddenCount > 0 && (
          <span className="mt-1 block font-semibold">
            {hiddenCount} {lang === 'so' ? 'kiis qarsoon ayaa laga qariyay akoonkaaga (default-deny).' : 'confidential case(s) hidden from your account (default-deny).'}
          </span>
        )}
      </AlertBox>

      {error && (
        <div className="mt-4">
          <AlertBox kind="error">{error}</AlertBox>
        </div>
      )}

      <Card className="mt-5 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Field label={t('search')} className="xl:col-span-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <TextInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('search')} className="pl-9" />
            </div>
          </Field>
          <Field label={t('court')}>
            <SelectInput value={courtFilter} onChange={(e) => setCourtFilter(e.target.value)}>
              <option value="all">{t('all')}</option>
              {courts.map((c) => (
                <option key={c.id} value={c.id}>
                  {pick(c.name_so, c.name_en)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('status')}>
            <SelectInput value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">{t('all')}</option>
              {['registered', 'active', 'scheduled', 'under_judgment', 'closed', 'appealed', 'archived'].map((s) => (
                <option key={s} value={s}>
                  {enumLabel('caseStatus', s)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('filter')}>
            <div className="flex gap-2">
              <SelectInput value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label={lang === 'so' ? 'Nooca kiiska' : 'Case type'}>
                <option value="all">{t('all')}</option>
                {['civil', 'criminal', 'family', 'land_property', 'commercial', 'administrative', 'personal_status'].map((s) => (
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
            </div>
          </Field>
        </div>
        <div className="mt-3 flex justify-end">
          <PrimaryButton type="button" onClick={() => void load()}>
            <Search className="h-4 w-4" /> {t('filter')}
          </PrimaryButton>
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
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('caseNumber')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('caseTitle')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('caseType')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('court')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('confidentiality')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('status')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('filingDate')}</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide">{t('actions')}</th>
                </tr>
              </thead>
              <tbody>
                {cases.map((c) => (
                  <tr key={c.id} className="cursor-pointer border-b border-slate-100 align-top hover:bg-slate-50" onClick={() => void openDetail(c.id)}>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-bold text-navy-900">{c.case_number}</td>
                    <td className="max-w-[300px] px-4 py-3">
                      <span className="line-clamp-2 font-medium text-slate-800">{pick(c.title_so, c.title_en)}</span>
                      <span className="mt-0.5 block truncate text-[11px] text-slate-400">{c.plaintiff_or_claimant_demo} vs {c.defendant_or_respondent_demo}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{enumLabel('caseType', c.case_type)}</td>
                    <td className="px-4 py-3 text-slate-600">{pick(c.court_name_so, c.court_name_en)}{c.court_code ? <span className="block text-[11px] text-slate-400">{c.court_code}</span> : null}</td>
                    <td className="px-4 py-3">
                      <StatusBadge value={c.confidentiality_level} label={enumLabel('confidentiality', c.confidentiality_level)} />
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge value={c.status} label={enumLabel('caseStatus', c.status)} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{formatDateOnly(c.filing_date)}</td>
                    <td className="px-4 py-3 text-right">
                      <GhostButton type="button" onClick={(e) => { e.stopPropagation(); void openDetail(c.id); }}>
                        <Eye className="h-4 w-4" /> {t('viewDetails')}
                      </GhostButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {cases.length === 0 && <p className="px-4 py-10 text-center text-sm text-slate-500">{t('noRecords')}</p>}
          </div>
        </Card>
      )}

      {/* Create case */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t('registerCase')} subtitle="DEMO DATA — fictitious parties only" wide>
        <form onSubmit={onCreate} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={`${t('caseTitle')} (SO)`} required className="sm:col-span-2">
            <TextInput value={form.title_so} onChange={(e) => setForm({ ...form, title_so: e.target.value })} required />
          </Field>
          <Field label={`${t('caseTitle')} (EN)`} required className="sm:col-span-2">
            <TextInput value={form.title_en} onChange={(e) => setForm({ ...form, title_en: e.target.value })} required />
          </Field>
          <Field label={t('court')} required>
            <SelectInput value={form.court_id} onChange={(e) => setForm({ ...form, court_id: e.target.value })} required>
              <option value="">{lang === 'so' ? '— Dooro maxkamad —' : '— Select court —'}</option>
              {courts.map((c) => (
                <option key={c.id} value={c.id}>
                  {pick(c.name_so, c.name_en)} ({c.code})
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('caseType')} required>
            <SelectInput value={form.case_type} onChange={(e) => setForm({ ...form, case_type: e.target.value })}>
              {['civil', 'criminal', 'family', 'land_property', 'commercial', 'administrative', 'personal_status'].map((s) => (
                <option key={s} value={s}>
                  {enumLabel('caseType', s)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('plaintiff')} required hint="DEMO — fictitious name">
            <TextInput value={form.plaintiff_or_claimant_demo} onChange={(e) => setForm({ ...form, plaintiff_or_claimant_demo: e.target.value })} required />
          </Field>
          <Field label={t('defendant')} required hint="DEMO — fictitious name">
            <TextInput value={form.defendant_or_respondent_demo} onChange={(e) => setForm({ ...form, defendant_or_respondent_demo: e.target.value })} required />
          </Field>
          <Field label={t('assignedJudge')}>
            <SelectInput value={form.assigned_judge_id} onChange={(e) => setForm({ ...form, assigned_judge_id: e.target.value })}>
              <option value="">{lang === 'so' ? '— Aan loo xilsaarin —' : '— Unassigned —'}</option>
              {judges.map((j) => (
                <option key={j.id} value={j.id}>
                  {pick(j.full_name_so, j.full_name_en)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('filingDate')} required>
            <TextInput type="date" value={form.filing_date} onChange={(e) => setForm({ ...form, filing_date: e.target.value })} required />
          </Field>
          <Field label={t('confidentiality')} required>
            <SelectInput value={form.confidentiality_level} onChange={(e) => setForm({ ...form, confidentiality_level: e.target.value })}>
              <option value="public_record">{enumLabel('confidentiality', 'public_record')}</option>
              <option value="restricted">{enumLabel('confidentiality', 'restricted')}</option>
              <option value="confidential" disabled={!canManageConf}>{enumLabel('confidentiality', 'confidential')}{!canManageConf ? ' — ' + t('onlyJudicialAllowed') : ''}</option>
            </SelectInput>
          </Field>
          <Field label={`${t('summary')} (SO)`} required className="sm:col-span-2">
            <TextArea value={form.summary_so} onChange={(e) => setForm({ ...form, summary_so: e.target.value })} required rows={3} />
          </Field>
          <Field label={`${t('summary')} (EN)`} required className="sm:col-span-2">
            <TextArea value={form.summary_en} onChange={(e) => setForm({ ...form, summary_en: e.target.value })} required rows={3} />
          </Field>
          <Field label={t('legalNotes')} className="sm:col-span-2">
            <TextArea value={form.legal_notes} onChange={(e) => setForm({ ...form, legal_notes: e.target.value })} rows={2} />
          </Field>
          <div className="sm:col-span-2">
            <FormActions cancelLabel={t('cancel')} submitLabel={t('registerCase')} busy={busy} onCancel={() => setCreateOpen(false)} />
          </div>
        </form>
      </Modal>

      {/* Case detail */}
      <Modal open={!!detail || detailLoading} onClose={() => setDetail(null)} title={detail ? `${detail.kase.case_number} — DEMO` : t('viewDetails')} wide>
        {detailLoading && !detail ? (
          <Spinner />
        ) : detail ? (
          <div className="space-y-6">
            {detail.kase.confidentiality_level !== 'public_record' && !detailPrivileged && (
              <AlertBox kind="warning">
                <span className="inline-flex items-center gap-2">
                  <Lock className="h-4 w-4 shrink-0" /> {t('unauthorizedConfidentialAlert')}
                </span>
              </AlertBox>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-lg font-bold text-navy-900">{pick(detail.kase.title_so, detail.kase.title_en)}</h3>
                <StatusBadge value={detail.kase.confidentiality_level} label={enumLabel('confidentiality', detail.kase.confidentiality_level)} />
                <StatusBadge value={detail.kase.status} label={enumLabel('caseStatus', detail.kase.status)} />
              </div>
              <div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
                <DetailRow label={t('court')}>{pick(detail.kase.court_name_so, detail.kase.court_name_en)} ({detail.kase.court_code})</DetailRow>
                <DetailRow label={t('caseType')}>{enumLabel('caseType', detail.kase.case_type)}</DetailRow>
                <DetailRow label={t('filingDate')}>{formatDateOnly(detail.kase.filing_date)}</DetailRow>
                <DetailRow label={t('plaintiff')}>{detail.kase.plaintiff_or_claimant_demo}</DetailRow>
                <DetailRow label={t('defendant')}>{detail.kase.defendant_or_respondent_demo}</DetailRow>
                <DetailRow label={t('assignedJudge')}>{pick(detail.kase.assigned_judge_name_so, detail.kase.assigned_judge_name_en) ?? '—'}</DetailRow>
                <div className="sm:col-span-2 lg:col-span-3">
                  <DetailRow label={t('summary')}>{pick(detail.kase.summary_so, detail.kase.summary_en)}</DetailRow>
                </div>
                {detail.kase.legal_notes && (
                  <div className="sm:col-span-2 lg:col-span-3">
                    <DetailRow label={t('legalNotes')}>{detail.kase.legal_notes}</DetailRow>
                  </div>
                )}
              </div>
            </div>

            {/* Documents */}
            <div>
              <h4 className="flex items-center gap-2 font-display text-base font-bold text-navy-900">
                <FilePlus2 className="h-5 w-5 text-navy-700" /> {t('caseDocuments')} ({detail.documents.length})
              </h4>
              {detail.documents.length === 0 ? (
                <p className="mt-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">{t('noRecords')}</p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {detail.documents.map((doc) => (
                    <li key={doc.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-800">{pick(doc.title_so, doc.title_en)}</p>
                        <p className="truncate font-mono text-[11px] text-slate-400">
                          {doc.original_filename} · {Math.max(1, Math.round(doc.file_size_bytes / 1024))} KB · SHA-256 {doc.sha256_hash.slice(0, 16)}…
                        </p>
                        {verifyResult[doc.id] && <p className="mt-1 text-xs font-semibold text-navy-800">{verifyResult[doc.id]}</p>}
                      </div>
                      <StatusBadge value={doc.confidentiality_level} label={enumLabel('confidentiality', doc.confidentiality_level)} />
                      <div className="flex gap-1.5">
                        <GhostButton type="button" onClick={() => void onDownload(doc)} title={t('download')}>
                          <Download className="h-4 w-4" />
                        </GhostButton>
                        {can('documents:verify_integrity') && (
                          <GhostButton type="button" onClick={() => void onVerify(doc)} title={t('verifyIntegrity')}>
                            <ShieldCheck className="h-4 w-4 text-emerald-700" />
                          </GhostButton>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {can('documents:upload') && detailPrivileged && (
                <form onSubmit={onUpload} className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <p className="flex items-center gap-2 text-sm font-semibold text-navy-900">
                    <Upload className="h-4 w-4" /> {t('uploadDocument')}
                  </p>
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Field label={`${t('caseTitle')} (SO)`}>
                      <TextInput value={uploadTitleSo} onChange={(e) => setUploadTitleSo(e.target.value)} placeholder={lang === 'so' ? 'Cinwaanka dukumentiga' : 'Document title'} />
                    </Field>
                    <Field label={`${t('caseTitle')} (EN)`}>
                      <TextInput value={uploadTitleEn} onChange={(e) => setUploadTitleEn(e.target.value)} placeholder="Document title" />
                    </Field>
                    <Field label={lang === 'so' ? 'Nooca dukumentiga' : 'Document type'}>
                      <SelectInput value={uploadType} onChange={(e) => setUploadType(e.target.value)}>
                        <option value="case_filing">{lang === 'so' ? 'Gudbinta kiiska' : 'Case filing'}</option>
                        <option value="evidence_record">{lang === 'so' ? 'Caddayn' : 'Evidence'}</option>
                        <option value="hearing_minutes">{lang === 'so' ? 'Qoraalka fadhiga' : 'Hearing minutes'}</option>
                        <option value="judgment_order">{lang === 'so' ? 'Amar go\'aan' : 'Judgment order'}</option>
                        <option value="appeal_submission">{lang === 'so' ? 'Gudbinta racfaanka' : 'Appeal submission'}</option>
                        <option value="other">{t('all') === 'Dhammaan' ? 'Kale' : 'Other'}</option>
                      </SelectInput>
                    </Field>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <input
                      type="file"
                      accept=".pdf,.txt,.csv,.json,.png,.jpg,.jpeg,.doc,.docx"
                      onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                      className="max-w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-navy-900 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-white hover:file:bg-navy-700"
                      required
                    />
                    <span className="text-[11px] text-slate-400">PDF/TXT/CSV/JSON/PNG/JPG/DOC ≤ 10 MB · {lang === 'so' ? 'SHA-256 si toos ah ayaa loo xisaabiyaa' : 'SHA-256 computed automatically'}</span>
                    <PrimaryButton type="submit" disabled={uploadBusy || !uploadFile}>
                      {uploadBusy ? <Upload className="h-4 w-4 animate-pulse" /> : <Upload className="h-4 w-4" />} {t('upload')}
                    </PrimaryButton>
                  </div>
                </form>
              )}
            </div>

            {/* Confidential access grants */}
            <div>
              <h4 className="flex items-center gap-2 font-display text-base font-bold text-navy-900">
                <KeyRound className="h-5 w-5 text-navy-700" /> {lang === 'so' ? 'Fasaxyada Gelitaanka Qarsoon' : 'Confidential Access Grants'}
              </h4>
              {detail.confidentialAccess.filter((g) => !g.revoked_at).length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">
                  {lang === 'so' ? 'Fasax cad oo kiis gaar ah lama bixin. Gelitaanka waxaa haysta Guddoomiyaha iyo Garsooraha loo xilsaaray oo keliya.' : 'No explicit per-case grants. Access is held only by the Chief Justice and assigned Judge.'}
                </p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {detail.confidentialAccess
                    .filter((g) => !g.revoked_at)
                    .map((g) => (
                      <li key={g.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5 text-sm">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-slate-800">{pick(g.user_full_name_so, g.user_full_name_en)}</p>
                          <p className="text-xs text-slate-500">
                            {g.reason} · {formatDateTime(g.granted_at)} · {lang === 'so' ? 'Waxaa bixiyay' : 'Granted by'} {g.granted_by_name}
                          </p>
                        </div>
                        {canManageConf && (
                          <GhostButton type="button" onClick={() => void onRevoke(g.user_id)} title={lang === 'so' ? 'Ka-noqo fasaxa' : 'Revoke'}>
                            <Trash2 className="h-4 w-4 text-red-600" />
                          </GhostButton>
                        )}
                      </li>
                    ))}
                </ul>
              )}
              {canManageConf && (
                <form onSubmit={onGrant} className="mt-3 grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                  <Field label={t('grantCaseAccess')}>
                    <SelectInput value={grantUserId} onChange={(e) => setGrantUserId(e.target.value)} required>
                      <option value="">{lang === 'so' ? '— Dooro isticmaale —' : '— Select user —'}</option>
                      {allUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {pick(u.full_name_so, u.full_name_en)} (@{u.username})
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                  <Field label={lang === 'so' ? 'Sababta (waa lagama maarmaan)' : 'Reason (required)'}>
                    <TextInput value={grantReason} onChange={(e) => setGrantReason(e.target.value)} required placeholder={lang === 'so' ? 'tusaale: u baahan yahay faylka' : 'e.g. requires file access'} />
                  </Field>
                  <PrimaryButton type="submit">
                    <KeyRound className="h-4 w-4" /> {t('grantCaseAccess')}
                  </PrimaryButton>
                </form>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
