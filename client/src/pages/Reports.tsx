import { useEffect, useMemo, useState } from 'react';
import { BarChart3, Download, FileSpreadsheet } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Court } from '@rcms/shared';
import { api, type ReportData } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { useLang } from '../lib/i18n.js';
import { useDemoMode } from '../lib/useDemoMode.js';
import { AlertBox, Card, DemoTag, Field, GhostButton, PageHeader, PrimaryButton, SelectInput, Spinner, TextInput, useToasts } from '../components/ui.js';

export default function ReportsPage() {
  const demoMode = useDemoMode();
  const { t, lang, pick, enumLabel } = useLang();
  const { can } = useAuth();
  const toast = useToasts();
  const [report, setReport] = useState<ReportData | null>(null);
  const [courts, setCourts] = useState<Court[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [courtId, setCourtId] = useState('all');
  const [caseType, setCaseType] = useState('all');
  const [status, setStatus] = useState('all');

  const buildQs = () => {
    const qs = new URLSearchParams();
    if (dateFrom) qs.set('date_from', dateFrom);
    if (dateTo) qs.set('date_to', dateTo);
    if (courtId !== 'all') qs.set('court_id', courtId);
    if (caseType !== 'all') qs.set('case_type', caseType);
    if (status !== 'all') qs.set('status', status);
    const s = qs.toString();
    return s ? `?${s}` : '';
  };

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [reportRes, courtsRes] = await Promise.all([api.report(buildQs()), api.courts()]);
      setReport(reportRes.report);
      setCourts(courtsRes.courts.filter((c) => c.court_level !== 'supreme_court_external'));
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

  const courtChart = useMemo(
    () =>
      (report?.cases_by_court ?? []).map((c) => ({
        name: c.court_code,
        fullName: pick(c.court_name_so, c.court_name_en),
        cases: c.case_count,
      })),
    [report, pick]
  );

  const agingChart = useMemo(() => {
    if (!report) return [];
    return [
      { bucket: lang === 'so' ? '0–30 maalmood' : '0–30 days', cases: report.aging.days_0_30 },
      { bucket: lang === 'so' ? '31–90 maalmood' : '31–90 days', cases: report.aging.days_31_90 },
      { bucket: lang === 'so' ? '91–180 maalmood' : '91–180 days', cases: report.aging.days_91_180 },
      { bucket: lang === 'so' ? '180+ maalmood' : 'Over 180 days', cases: report.aging.days_over_180 },
    ];
  }, [report, lang]);

  const onExport = async () => {
    try {
      await api.exportReportCsv(buildQs());
      toast.push('success', lang === 'so' ? 'Warbixinta CSV waa la soo dejiyay (DEMO).' : 'CSV report downloaded (DEMO).');
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : t('errorOccurred'));
    }
  };

  return (
    <div>
      <PageHeader
        title={t('reportsTitle')}
        subtitle={t('reportsSubtitle')}
        actions={
          can('reports:export') ? (
            <PrimaryButton onClick={() => void onExport()}>
              <Download className="h-4 w-4" /> {t('exportCsv')}
            </PrimaryButton>
          ) : undefined
        }
      />

      {demoMode && <AlertBox kind="warning">{t('demoBannerText')}</AlertBox>}
      {error && (
        <div className="mt-4">
          <AlertBox kind="error">{error}</AlertBox>
        </div>
      )}

      <Card className="mt-5 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Field label={t('dateFrom')}>
            <TextInput type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </Field>
          <Field label={t('dateTo')}>
            <TextInput type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </Field>
          <Field label={t('court')}>
            <SelectInput value={courtId} onChange={(e) => setCourtId(e.target.value)}>
              <option value="all">{t('all')}</option>
              {courts.map((c) => (
                <option key={c.id} value={c.id}>
                  {pick(c.name_so, c.name_en)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('caseType')}>
            <SelectInput value={caseType} onChange={(e) => setCaseType(e.target.value)}>
              <option value="all">{t('all')}</option>
              {['civil', 'criminal', 'family', 'land_property', 'commercial', 'administrative', 'personal_status'].map((s) => (
                <option key={s} value={s}>
                  {enumLabel('caseType', s)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('status')}>
            <SelectInput value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">{t('all')}</option>
              {['registered', 'active', 'scheduled', 'under_judgment', 'closed', 'appealed', 'archived'].map((s) => (
                <option key={s} value={s}>
                  {enumLabel('caseStatus', s)}
                </option>
              ))}
            </SelectInput>
          </Field>
        </div>
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <GhostButton
            type="button"
            onClick={() => {
              setDateFrom('');
              setDateTo('');
              setCourtId('all');
              setCaseType('all');
              setStatus('all');
            }}
          >
            {t('cancel')}
          </GhostButton>
          <PrimaryButton type="button" onClick={() => void load()}>
            <BarChart3 className="h-4 w-4" /> {t('filter')} / {t('reportsTitle')}
          </PrimaryButton>
        </div>
      </Card>

      {loading ? (
        <Spinner />
      ) : report ? (
        <>
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              { label: t('totalFilteredCases'), value: report.totals.total_filtered_cases },
              { label: t('resolutionRate'), value: `${report.totals.resolution_rate}%` },
              { label: t('judicialOutput'), value: report.totals.judgments_recorded },
              { label: t('archivedCount'), value: report.totals.archived_volumes },
            ].map((kpi) => (
              <Card key={kpi.label} className="p-5">
                <p className="flex items-center justify-between text-[12px] font-semibold uppercase tracking-wide text-slate-500">
                  {kpi.label} <DemoTag lang={lang} />
                </p>
                <p className="mt-2 font-display text-[30px] font-bold leading-none text-navy-900">{kpi.value}</p>
                <p className="mt-2 text-xs text-slate-400">
                  {lang === 'so' ? 'Active' : 'Active'}: {report.totals.active_cases} · {lang === 'so' ? 'Xiran' : 'Closed'}: {report.totals.closed_cases} ·{' '}
                  {lang === 'so' ? 'Racfaano' : 'Appeals'}: {report.totals.appeals_filed}
                </p>
              </Card>
            ))}
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Card className="p-5">
              <h2 className="mb-1 flex items-center justify-between font-display text-base font-bold text-navy-900">
                {lang === 'so' ? 'Kiisaska Maxkamad Kasta' : 'Cases by Court'}
                <DemoTag lang={lang} />
              </h2>
              <p className="mb-3 text-xs text-slate-400">{lang === 'so' ? 'Kiisaska qarsoon ee aan fasaxa lahayn lama tirinayo.' : 'Confidential cases outside your clearance are excluded from counts.'}</p>
              <div className="h-[280px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={courtChart} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                    <Tooltip />
                    <Bar dataKey="cases" radius={[6, 6, 0, 0]} name={lang === 'so' ? 'Kiisaska' : 'Cases'}>
                      {courtChart.map((entry, idx) => (
                        <Cell key={entry.name} fill={idx % 2 === 0 ? '#0B1F3A' : '#C59B3F'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card className="p-5">
              <h2 className="mb-1 flex items-center justify-between font-display text-base font-bold text-navy-900">
                {t('agingSummary')}
                <DemoTag lang={lang} />
              </h2>
              <p className="mb-3 text-xs text-slate-400">{lang === 'so' ? 'Kiisaska furan iyadoo loo eego muddoodii ay furnaayeen.' : 'Open cases by age since filing.'}</p>
              <div className="h-[280px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={agingChart} layout="vertical" margin={{ top: 8, right: 16, left: 12, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis type="category" dataKey="bucket" width={110} tick={{ fontSize: 11, fill: '#475569' }} />
                    <Tooltip />
                    <Bar dataKey="cases" fill="#16345e" radius={[0, 6, 6, 0]} name={lang === 'so' ? 'Kiisaska' : 'Cases'} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Card className="overflow-hidden">
              <div className="border-b border-slate-100 px-5 py-3">
                <h2 className="flex items-center gap-2 font-display text-base font-bold text-navy-900">
                  <FileSpreadsheet className="h-5 w-5 text-navy-700" /> {lang === 'so' ? 'Kiisaska Maxkamadaha' : 'Cases by Court'} — DEMO
                </h2>
              </div>
              <table className="w-full text-left text-sm">
                <thead className="bg-navy-50 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-2.5 font-semibold">{t('court')}</th>
                    <th className="px-5 py-2.5 font-semibold">{t('courtLevel')}</th>
                    <th className="px-5 py-2.5 text-right font-semibold">{t('kpiTotalCases')}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.cases_by_court.map((c) => (
                    <tr key={c.court_code} className="border-b border-slate-100 last:border-0">
                      <td className="px-5 py-2.5">
                        <span className="font-medium text-slate-800">{pick(c.court_name_so, c.court_name_en)}</span>
                        <span className="block font-mono text-[11px] text-slate-400">{c.court_code}</span>
                      </td>
                      <td className="px-5 py-2.5 text-slate-600">{enumLabel('courtLevel', c.court_level)}</td>
                      <td className="px-5 py-2.5 text-right font-bold text-navy-900">{c.case_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <div className="grid gap-4 sm:grid-cols-2">
              <Card className="overflow-hidden">
                <div className="border-b border-slate-100 px-5 py-3">
                  <h2 className="font-display text-base font-bold text-navy-900">{t('casesByCategory')}</h2>
                </div>
                <table className="w-full text-left text-sm">
                  <tbody>
                    {report.cases_by_category.map((c) => (
                      <tr key={c.case_type} className="border-b border-slate-100 last:border-0">
                        <td className="px-5 py-2.5 text-slate-700">{enumLabel('caseType', c.case_type)}</td>
                        <td className="px-5 py-2.5 text-right font-bold text-navy-900">{c.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
              <Card className="overflow-hidden">
                <div className="border-b border-slate-100 px-5 py-3">
                  <h2 className="font-display text-base font-bold text-navy-900">{lang === 'so' ? 'Kiisaska Xaalad' : 'Cases by Status'}</h2>
                </div>
                <table className="w-full text-left text-sm">
                  <tbody>
                    {report.cases_by_status.map((c) => (
                      <tr key={c.status} className="border-b border-slate-100 last:border-0">
                        <td className="px-5 py-2.5 text-slate-700">{enumLabel('caseStatus', c.status)}</td>
                        <td className="px-5 py-2.5 text-right font-bold text-navy-900">{c.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
