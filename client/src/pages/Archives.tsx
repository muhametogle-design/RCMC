import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Archive, Download, Eye, Plus, RefreshCw, Search, ShieldCheck, Upload } from 'lucide-react';
import type { CaseDocument, Court, CourtCase, DigitalArchive } from '@rcms/shared';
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

export default function ArchivesPage() {
  const { t, lang, pick, enumLabel } = useLang();
  const { can } = useAuth();
  const toast = useToasts();
  const [archives, setArchives] = useState<DigitalArchive[]>([]);
  const [courts, setCourts] = useState<Court[]>([]);
  const [closedCases, setClosedCases] = useState<CourtCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ archive: DigitalArchive; documents: CaseDocument[] } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [verified, setVerified] = useState<string | null>(null);
  const [docVerify, setDocVerify] = useState<Record<string, 'valid' | 'invalid'>>({});
  const [filters, setFilters] = useState({ q: '', court_id: '', year: '', case_type: '' });

  const [form, setForm] = useState({
    original_case_number: '',
    court_id: '',
    district: 'Laas Caanood',
    archive_year: new Date().getFullYear(),
    volume_box_ref: '',
    shelf_location: '',
    title_so: '',
    title_en: '',
    confidentiality_level: 'public_archive',
    retention_period: '25_years',
    digitization_status: 'indexed_only',
    notes_so: '',
    notes_en: '',
  });
  const [transferForm, setTransferForm] = useState({
    case_id: '',
    volume_box_ref: '',
    shelf_location: '',
    retention_period: '25_years',
    notes_so: '',
    notes_en: '',
  });

  const load = useCallback(async (applied = filters) => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (applied.q.trim()) qs.set('q', applied.q.trim());
      if (applied.court_id) qs.set('court_id', applied.court_id);
      if (applied.year) qs.set('year', applied.year);
      if (applied.case_type) qs.set('case_type', applied.case_type);
      const [archivesRes, courtsRes, casesRes] = await Promise.all([
        api.archives(qs.toString() ? `?${qs.toString()}` : ''),
        api.courts(),
        api.cases('?status=closed&limit=200').catch(() => ({ cases: [] as CourtCase[], total: 0, hiddenConfidentialCount: 0 })),
      ]);
      setArchives(archivesRes.archives);
      setCourts(courtsRes.courts.filter((c) => c.court_level !== 'supreme_court_external'));
      setClosedCases(casesRes.cases);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setLoading(false);
    }
  }, [filters, t]);

  useEffect(() => {
    void load(filters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const canCreate = can('archives:create');

  const verifyDoc = async (docId: string) => {
    try {
      const res = await api.verifyDocument(docId);
      setDocVerify((prev) => ({ ...prev, [docId]: res.valid ? 'valid' : 'invalid' }));
      toast.push(res.valid ? 'success' : 'error', res.valid ? t('integrityValid') : t('integrityInvalid'));
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : t('errorOccurred'));
    }
  };

  const openDetail = async (id: string) => {
    setVerified(null);
    try {
      const res = await api.archiveDetail(id);
      setDetail(res);
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : t('errorOccurred'));
    }
  };

  const onCreate = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.createArchive({ ...form, archive_year: Number(form.archive_year), original_case_id: null });
      toast.push('success', lang === 'so' ? 'Kayd cusub waa la diiwaangeliyay (DEMO).' : 'Archive volume registered (DEMO).');
      setCreateOpen(false);
      await load();
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const onTransfer = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.transferCaseToArchive(transferForm);
      toast.push('success', `${lang === 'so' ? 'Kiisku waa la kaydiyay' : 'Case archived'}: ${res.archive.archive_code} (DEMO)`);
      setTransferOpen(false);
      await load();
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const onUploadScan = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !uploadFile) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('archive_id', detail.archive.id);
      fd.append('title_so', `Iskaanka Kaydka — ${detail.archive.archive_code}`);
      fd.append('title_en', `Archival Scan — ${detail.archive.archive_code}`);
      fd.append('document_type', 'archival_scan');
      const res = await api.uploadDocument(fd);
      toast.push('success', `${lang === 'so' ? 'Iskaanku waa la kaydiyay' : 'Scan stored'} — SHA-256 ${res.document.sha256_hash.slice(0, 16)}…`);
      setUploadFile(null);
      await openDetail(detail.archive.id);
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const onVerifyArchive = async () => {
    if (!detail) return;
    const doc = detail.documents[0];
    if (!doc) {
      toast.push('info', lang === 'so' ? 'Kaydkan dukumenti la iskaansaday malaha — saxnaanta waa la hubin karaa marka fayl la soo geliyo.' : 'No scanned document attached yet — integrity can be verified after upload.');
      if (detail.archive.integrity_sha256) setVerified(`${lang === 'so' ? 'Hash-ka Kaydka' : 'Archive hash'}: ${detail.archive.integrity_sha256.slice(0, 24)}…`);
      return;
    }
    try {
      const res = await api.verifyDocument(doc.id);
      setVerified(res.valid ? t('integrityValid') : t('integrityInvalid'));
      toast.push(res.valid ? 'success' : 'error', res.valid ? t('integrityValid') : t('integrityInvalid'));
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : t('errorOccurred'));
    }
  };

  return (
    <div>
      <PageHeader
        title={t('archivesTitle')}
        subtitle={t('archivesSubtitle')}
        actions={
          canCreate ? (
            <div className="flex flex-wrap gap-2">
              <PrimaryButton onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" /> {t('registerArchive')}
              </PrimaryButton>
              <GhostButton onClick={() => setTransferOpen(true)}>
                <Archive className="h-4 w-4" /> {t('archiveThisCase')}
              </GhostButton>
            </div>
          ) : undefined
        }
      />

      <AlertBox kind="info">
        {lang === 'so'
          ? 'Kaydadka qarsoon (confidential_archive) si toos ah ayaa looga qariyaa liiska marka aadan fasaxa u lahayn. Saxnaanta dukumentiyada waxaa la hubiyaa SHA-256.'
          : 'Confidential archives are excluded from this list unless you are privileged for them. Document integrity is verified with SHA-256.'}
      </AlertBox>

      <Card className="mt-4 p-4">
        <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
          <Search className="h-4 w-4" /> {t('archiveSearchTitle')}
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void load();
          }}
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
        >
          <TextInput
            placeholder={`${t('searchCaseNumber')} / ${t('searchParty')}`}
            value={filters.q}
            onChange={(e) => setFilters({ ...filters, q: e.target.value })}
            aria-label={t('searchCaseNumber')}
          />
          <SelectInput value={filters.court_id} onChange={(e) => setFilters({ ...filters, court_id: e.target.value })} aria-label={t('court')}>
            <option value="">{t('allCourts')}</option>
            {courts.map((c) => (
              <option key={c.id} value={c.id}>
                {pick(c.name_so, c.name_en)}
              </option>
            ))}
          </SelectInput>
          <TextInput
            type="number"
            min={1900}
            max={2100}
            placeholder={t('searchYear')}
            value={filters.year}
            onChange={(e) => setFilters({ ...filters, year: e.target.value })}
            aria-label={t('searchYear')}
          />
          <SelectInput value={filters.case_type} onChange={(e) => setFilters({ ...filters, case_type: e.target.value })} aria-label={t('searchCaseType')}>
            <option value="">{t('allTypes')}</option>
            {['civil', 'criminal', 'family', 'land_property', 'commercial', 'administrative', 'personal_status'].map((c) => (
              <option key={c} value={c}>
                {enumLabel('caseType', c)}
              </option>
            ))}
          </SelectInput>
          <div className="flex gap-2">
            <GhostButton type="submit">
              <Search className="h-4 w-4" /> {t('search')}
            </GhostButton>
            <GhostButton
              type="button"
              onClick={() => {
                const cleared = { q: '', court_id: '', year: '', case_type: '' };
                setFilters(cleared);
                void load(cleared);
              }}
            >
              <RefreshCw className="h-4 w-4" /> {t('refresh')}
            </GhostButton>
          </div>
        </form>
      </Card>

      {error && (
        <div className="mt-4">
          <AlertBox kind="error">{error}</AlertBox>
        </div>
      )}

      {loading ? (
        <Spinner />
      ) : (
        <Card className="mt-5 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('archiveCode')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('caseTitle')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('district')} / {t('archiveYear')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('volumeBox')} / {t('shelfLocation')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('confidentiality')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('retentionPeriod')} / {t('digitizationStatus')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('integrityInfo')}</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide">{t('actions')}</th>
                </tr>
              </thead>
              <tbody>
                {archives.map((a) => (
                  <tr key={a.id} className="border-b border-slate-100 align-top hover:bg-slate-50">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-bold text-navy-900">{a.archive_code}</td>
                    <td className="max-w-[300px] px-4 py-3">
                      <span className="line-clamp-2 font-medium text-slate-800">{pick(a.title_so, a.title_en)}</span>
                      <span className="block truncate font-mono text-[11px] text-slate-400">{a.original_case_number}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                      {a.district}
                      <span className="block text-xs text-slate-400">{a.archive_year}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {a.volume_box_ref}
                      <span className="block text-slate-400">{a.shelf_location} · {a.documents_count ?? 0} doc(s)</span>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge value={a.confidentiality_level} label={enumLabel('confidentiality', a.confidentiality_level)} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                      {enumLabel('retention', a.retention_period)}
                      <span className="block text-slate-400">{enumLabel('digitization', a.digitization_status)}</span>
                    </td>
                    <td className="px-4 py-3">
                      {a.integrity_sha256 ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                          <ShieldCheck className="h-3.5 w-3.5" /> {t('integrityRecorded')}
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-500">{t('integrityMissing')}</span>
                      )}
                      <span className="mt-0.5 block break-all font-mono text-[10px] text-slate-400">
                        {a.integrity_sha256 ? `${a.integrity_sha256.slice(0, 20)}…` : '—'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <GhostButton type="button" onClick={() => void openDetail(a.id)}>
                        <Eye className="h-4 w-4" /> {t('viewArchive')}
                      </GhostButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {archives.length === 0 && <p className="px-4 py-10 text-center text-sm text-slate-500">{t('noArchivesMatch')}</p>}
          </div>
        </Card>
      )}

      {/* Create archive */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t('registerArchive')} subtitle="DEMO DATA" wide>
        <form onSubmit={onCreate} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('caseNumber')} required hint="DEMO reference number">
            <TextInput value={form.original_case_number} onChange={(e) => setForm({ ...form, original_case_number: e.target.value })} required />
          </Field>
          <Field label={t('court')} required>
            <SelectInput value={form.court_id} onChange={(e) => setForm({ ...form, court_id: e.target.value })} required>
              <option value="">{lang === 'so' ? '— Dooro —' : '— Select —'}</option>
              {courts.map((c) => (
                <option key={c.id} value={c.id}>
                  {pick(c.name_so, c.name_en)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={`${t('caseTitle')} (SO)`} required className="sm:col-span-2">
            <TextInput value={form.title_so} onChange={(e) => setForm({ ...form, title_so: e.target.value })} required />
          </Field>
          <Field label={`${t('caseTitle')} (EN)`} required className="sm:col-span-2">
            <TextInput value={form.title_en} onChange={(e) => setForm({ ...form, title_en: e.target.value })} required />
          </Field>
          <Field label={t('district')} required>
            <TextInput value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} required />
          </Field>
          <Field label={t('archiveYear')} required>
            <TextInput type="number" min={1970} max={2100} value={form.archive_year} onChange={(e) => setForm({ ...form, archive_year: Number(e.target.value) })} required />
          </Field>
          <Field label={t('volumeBox')} required>
            <TextInput value={form.volume_box_ref} onChange={(e) => setForm({ ...form, volume_box_ref: e.target.value })} required />
          </Field>
          <Field label={t('shelfLocation')} required>
            <TextInput value={form.shelf_location} onChange={(e) => setForm({ ...form, shelf_location: e.target.value })} required />
          </Field>
          <Field label={t('confidentiality')} required>
            <SelectInput value={form.confidentiality_level} onChange={(e) => setForm({ ...form, confidentiality_level: e.target.value })}>
              <option value="public_archive">{enumLabel('confidentiality', 'public_archive')}</option>
              <option value="restricted_archive">{enumLabel('confidentiality', 'restricted_archive')}</option>
              <option value="confidential_archive">{enumLabel('confidentiality', 'confidential_archive')}</option>
            </SelectInput>
          </Field>
          <Field label={t('retentionPeriod')}>
            <SelectInput value={form.retention_period} onChange={(e) => setForm({ ...form, retention_period: e.target.value })}>
              <option value="permanent">{enumLabel('retention', 'permanent')}</option>
              <option value="25_years">{enumLabel('retention', '25_years')}</option>
              <option value="10_years">{enumLabel('retention', '10_years')}</option>
            </SelectInput>
          </Field>
          <Field label={t('digitizationStatus')}>
            <SelectInput value={form.digitization_status} onChange={(e) => setForm({ ...form, digitization_status: e.target.value })}>
              <option value="digitized">{enumLabel('digitization', 'digitized')}</option>
              <option value="indexed_only">{enumLabel('digitization', 'indexed_only')}</option>
              <option value="pending_scan">{enumLabel('digitization', 'pending_scan')}</option>
            </SelectInput>
          </Field>
          <Field label={`${lang === 'so' ? 'Qoraallada' : 'Notes'} (SO)`} className="sm:col-span-2">
            <TextArea value={form.notes_so} onChange={(e) => setForm({ ...form, notes_so: e.target.value })} rows={2} />
          </Field>
          <Field label={`${lang === 'so' ? 'Qoraallada' : 'Notes'} (EN)`} className="sm:col-span-2">
            <TextArea value={form.notes_en} onChange={(e) => setForm({ ...form, notes_en: e.target.value })} rows={2} />
          </Field>
          <div className="sm:col-span-2">
            <FormActions cancelLabel={t('cancel')} submitLabel={t('create')} busy={busy} onCancel={() => setCreateOpen(false)} />
          </div>
        </form>
      </Modal>

      {/* Transfer closed case */}
      <Modal open={transferOpen} onClose={() => setTransferOpen(false)} title={t('archiveThisCase')} subtitle={lang === 'so' ? 'Kiis xiran oo la wareejinayo kaydka dijitaalka.' : 'Transfer a closed case into the digital archive registry.'}>
        <form onSubmit={onTransfer} className="grid grid-cols-1 gap-4">
          <Field label={t('caseNumber')} required>
            <SelectInput value={transferForm.case_id} onChange={(e) => setTransferForm({ ...transferForm, case_id: e.target.value })} required>
              <option value="">{lang === 'so' ? '— Dooro kiis xiran —' : '— Select closed case —'}</option>
              {closedCases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.case_number} — {pick(c.title_so, c.title_en)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={t('volumeBox')} required>
              <TextInput value={transferForm.volume_box_ref} onChange={(e) => setTransferForm({ ...transferForm, volume_box_ref: e.target.value })} required />
            </Field>
            <Field label={t('shelfLocation')} required>
              <TextInput value={transferForm.shelf_location} onChange={(e) => setTransferForm({ ...transferForm, shelf_location: e.target.value })} required />
            </Field>
          </div>
          <Field label={t('retentionPeriod')}>
            <SelectInput value={transferForm.retention_period} onChange={(e) => setTransferForm({ ...transferForm, retention_period: e.target.value })}>
              <option value="permanent">{enumLabel('retention', 'permanent')}</option>
              <option value="25_years">{enumLabel('retention', '25_years')}</option>
              <option value="10_years">{enumLabel('retention', '10_years')}</option>
            </SelectInput>
          </Field>
          <Field label={`${lang === 'so' ? 'Qoraallada' : 'Notes'} (EN/SO)`}>
            <TextArea value={transferForm.notes_en} onChange={(e) => setTransferForm({ ...transferForm, notes_en: e.target.value, notes_so: e.target.value })} rows={2} />
          </Field>
          <FormActions cancelLabel={t('cancel')} submitLabel={t('archiveThisCase')} busy={busy} onCancel={() => setTransferOpen(false)} />
        </form>
      </Modal>

      {/* Detail */}
      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail ? `${detail.archive.archive_code} — DEMO` : ''} wide>
        {detail && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
              <DetailRow label={t('caseTitle')}>{pick(detail.archive.title_so, detail.archive.title_en)}</DetailRow>
              <DetailRow label={t('caseNumber')}>{detail.archive.original_case_number}</DetailRow>
              <DetailRow label={t('court')}>{pick(detail.archive.court_name_so, detail.archive.court_name_en)}</DetailRow>
              <DetailRow label={t('district')}>{detail.archive.district} · {detail.archive.archive_year}</DetailRow>
              <DetailRow label={t('caseType')}>{detail.archive.case_type ? enumLabel('caseType', detail.archive.case_type) : '—'}</DetailRow>
              <DetailRow label={t('tabParties')}>
                {detail.archive.claimant_demo && detail.archive.respondent_demo
                  ? `${detail.archive.claimant_demo} · ${detail.archive.respondent_demo}`
                  : t('confidentialArchiveRestricted')}
              </DetailRow>
              <DetailRow label={t('volumeBox')}>{detail.archive.volume_box_ref}</DetailRow>
              <DetailRow label={t('shelfLocation')}>{detail.archive.shelf_location}</DetailRow>
              <DetailRow label={t('confidentiality')}>
                <StatusBadge value={detail.archive.confidentiality_level} label={enumLabel('confidentiality', detail.archive.confidentiality_level)} />
              </DetailRow>
              <DetailRow label={t('retentionPeriod')}>{enumLabel('retention', detail.archive.retention_period)}</DetailRow>
              <DetailRow label={t('digitizationStatus')}>{enumLabel('digitization', detail.archive.digitization_status)}</DetailRow>
              <DetailRow label={lang === 'so' ? 'Waxaa Kaydiyay' : 'Archived By'}>
                {detail.archive.archived_by_name} · {formatDateTime(detail.archive.archived_at)}
              </DetailRow>
              <div className="sm:col-span-2">
                <DetailRow label="SHA-256">
                  <span className="break-all font-mono text-xs">{detail.archive.integrity_sha256 ?? (lang === 'so' ? '— Lamagixiyo (indexed only) —' : '— Not yet hashed (indexed only) —')}</span>
                </DetailRow>
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <DetailRow label={lang === 'so' ? 'Qoraallada' : 'Notes'}>{pick(detail.archive.notes_so, detail.archive.notes_en)}</DetailRow>
              </div>
            </div>

            {verified && <AlertBox kind="success">{verified}</AlertBox>}

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-display text-base font-bold text-navy-900">
                  {lang === 'so' ? 'Dukumentiyada Kaydka' : 'Archive Documents'} ({detail.documents.length})
                </h4>
                <GhostButton type="button" onClick={() => void onVerifyArchive()}>
                  <ShieldCheck className="h-4 w-4 text-emerald-700" /> {t('verifyIntegrity')}
                </GhostButton>
              </div>
              {detail.documents.length === 0 ? (
                <p className="mt-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                  {lang === 'so' ? 'Iskaan la soo geliyay malaha — soo gel dukumentiga hoose.' : 'No scan uploaded yet — upload one below.'}
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {detail.documents.map((doc) => (
                    <li key={doc.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-800">{pick(doc.title_so, doc.title_en)}</p>
                        <p className="truncate font-mono text-[11px] text-slate-400">
                          {doc.original_filename} · {formatDateOnly(doc.created_at)} · SHA-256 {doc.sha256_hash.slice(0, 16)}…
                        </p>
                      </div>
                      {docVerify[doc.id] && (
                        <span className={`text-[11px] font-semibold ${docVerify[doc.id] === 'valid' ? 'text-emerald-700' : 'text-red-700'}`}>
                          {docVerify[doc.id] === 'valid' ? t('integrityMatch') : t('integrityMismatch')}
                        </span>
                      )}
                      {can('documents:verify_integrity') && (
                        <GhostButton type="button" onClick={() => void verifyDoc(doc.id)}>
                          <ShieldCheck className="h-4 w-4" /> {t('verifyIntegrity')}
                        </GhostButton>
                      )}
                      <GhostButton
                        type="button"
                        onClick={async () => {
                          try {
                            await api.downloadDocument(doc.id, doc.original_filename);
                          } catch (e) {
                            toast.push('error', e instanceof Error ? e.message : t('errorOccurred'));
                          }
                        }}
                      >
                        <Download className="h-4 w-4" /> {t('download')}
                      </GhostButton>
                    </li>
                  ))}
                </ul>
              )}

              {can('archives:upload_scan') && (
                <form onSubmit={onUploadScan} className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <p className="flex items-center gap-2 text-sm font-semibold text-navy-900">
                    <Upload className="h-4 w-4" /> {lang === 'so' ? 'Soo-gel Iskaan Kayd (SHA-256 si toos ah)' : 'Upload Archival Scan (SHA-256 automatic)'}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <input
                      type="file"
                      accept=".pdf,.txt,.csv,.json,.png,.jpg,.jpeg,.doc,.docx"
                      onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                      className="max-w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-navy-900 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-white hover:file:bg-navy-700"
                      required
                    />
                    <PrimaryButton type="submit" disabled={busy || !uploadFile}>
                      <Upload className="h-4 w-4" /> {t('upload')}
                    </PrimaryButton>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
