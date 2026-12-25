import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Archive,
  ArrowRight,
  CalendarClock,
  ClipboardList,
  FileText,
  FolderCheck,
  Gavel,
  LayoutDashboard,
  Scale,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { DashboardSummary } from '@rcms/shared';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatDateOnly, formatDateTime, useLang } from '../lib/i18n.js';
import { useDemoMode } from '../lib/useDemoMode.js';
import { AlertBox, Card, DemoTag, PageHeader, Spinner, StatusBadge } from '../components/ui.js';

const CHART_COLORS = ['#0B1F3A', '#16345e', '#C59B3F', '#2f6f4e', '#7c5cbf', '#9a6a1f', '#33526e'];

export default function DashboardPage() {
  const demoMode = useDemoMode();
  const { t, lang, pick, enumLabel } = useLang();
  const { user, can } = useAuth();
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .dashboard()
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : t('errorOccurred'));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const levelChart = useMemo(
    () =>
      (data?.cases_by_court_level ?? []).map((row) => ({
        name: pick(row.label_so, row.label_en),
        cases: row.count,
      })),
    [data, pick]
  );

  const categoryChart = useMemo(
    () =>
      (data?.cases_by_category ?? []).map((row) => ({
        name: enumLabel('caseType', row.case_type),
        value: row.count,
      })),
    [data, enumLabel]
  );

  if (error) {
    return (
      <div>
        <PageHeader title={t('dashboardTitle')} subtitle={t('dashboardSubtitle')} />
        <AlertBox kind="error">{error}</AlertBox>
      </div>
    );
  }
  if (!data) {
    return (
      <div>
        <PageHeader title={t('dashboardTitle')} subtitle={t('dashboardSubtitle')} />
        <Spinner />
      </div>
    );
  }

  const stats = data.stats;
  const kpis = [
    { label: t('kpiTotalCases'), value: stats.total_cases, icon: <FileText className="h-6 w-6" />, sub: `DEMO • ${t('kpiActiveCases')}: ${stats.active_cases}` },
    { label: t('kpiActiveCases'), value: stats.active_cases, icon: <LayoutDashboard className="h-6 w-6" />, sub: lang === 'so' ? 'Kiisaska socda hadda' : 'Cases currently in progress' },
    { label: t('kpiClosedCases'), value: stats.closed_cases, icon: <FolderCheck className="h-6 w-6" />, sub: `${t('kpiArchivedFiles')}: ${stats.archived_files}` },
    { label: t('kpiUpcomingHearings'), value: stats.upcoming_hearings, icon: <CalendarClock className="h-6 w-6" />, sub: lang === 'so' ? ' Jadwalka soo socda' : 'Forward court calendar' },
    { label: t('kpiRecentJudgments'), value: stats.recent_judgments, icon: <Gavel className="h-6 w-6" />, sub: lang === 'so' ? '90-kii maalmood ee la soo dhaafay' : 'Last 90 days' },
    { label: t('kpiPendingAppeals'), value: stats.pending_appeals, icon: <Scale className="h-6 w-6" />, sub: `${t('kpiPendingReferrals')}: ${stats.pending_supreme_referrals}` },
  ];

  return (
    <div>
      <PageHeader
        title={t('dashboardTitle')}
        subtitle={t('dashboardSubtitle')}
        actions={
          demoMode ? (
            <span className="inline-flex items-center gap-2 rounded-full border border-gold-500 bg-gold-100 px-3 py-1.5 text-xs font-bold tracking-wide text-gold-600">
              {t('demoBadge')}
            </span>
          ) : undefined
        }
      />

      <div className="mb-5 space-y-3">
        {demoMode && <AlertBox kind="warning">{t('demoBannerText')}</AlertBox>}
        {data.confidential_hidden_count > 0 && (
          <AlertBox kind="info">
            <span className="inline-flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>
                {t('confidentialHiddenNotice')} ({data.confidential_hidden_count}{' '}
                {lang === 'so' ? 'kiis qarsoon ayaa la qariyay' : 'confidential case(s) hidden'})
              </span>
            </span>
          </AlertBox>
        )}
        {user && (
          <p className="text-xs text-slate-500">
            {t('activeScopeNotice')}{' '}
            <span className="font-semibold text-navy-900">
              {pick(user.full_name_so, user.full_name_en)} —{' '}
              {data.role_label_so ? pick(data.role_label_so, data.role_label_en) : user.role}
            </span>
            {user.court_name_so && (
              <>
                {' · '}
                {pick(user.court_name_so, user.court_name_en)}
              </>
            )}
          </p>
        )}
      </div>

      {/* KPI grid — required dashboard metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {kpis.map((kpi) => (
          <Card key={kpi.label} className="overflow-hidden">
            <div className="flex items-start justify-between p-5">
              <div>
                <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">{kpi.label}</p>
                <p className="mt-1.5 font-display text-[34px] font-bold leading-none text-navy-900">{kpi.value}</p>
                <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
                  <DemoTag lang={lang} /> {kpi.sub}
                </p>
              </div>
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-gold-400 shadow-sm">{kpi.icon}</div>
            </div>
            <div className="h-1 bg-gradient-to-r from-navy-900 via-gold-500 to-navy-900" />
          </Card>
        ))}
      </div>

      {/* Role-specific action queues */}
      {data.tasks.length > 0 && (
        <Card className="mt-6 p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-navy-900">
              <ClipboardList className="h-5 w-5 text-navy-700" /> {t('myTasks')}
            </h2>
            <DemoTag lang={lang} />
          </div>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {data.tasks.map((task) => (
              <li key={task.key}>
                <Link
                  to={task.link}
                  className={`flex h-full items-center justify-between gap-3 rounded-xl border px-4 py-3 transition hover:shadow-sm ${
                    task.severity === 'attention'
                      ? 'border-amber-200 bg-amber-50 hover:border-amber-300'
                      : 'border-slate-200 bg-white hover:border-navy-300'
                  }`}
                >
                  <span>
                    <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      {pick(task.label_so, task.label_en)}
                    </span>
                    <span className="mt-1 block font-display text-2xl font-bold leading-none text-navy-900">{task.count}</span>
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-navy-700" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* Workflow module shortcuts */}
      <div className="mt-4 flex flex-wrap gap-2">
        {user && ['court_clerk', 'court_admin', 'chief_justice'].includes(user.role) && (
          <Link to="/review" className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-navy-900 hover:border-navy-300">
            <ShieldCheck className="h-4 w-4 text-sky-700" /> {t('navRegistrarReview')}
          </Link>
        )}
        {user && ['court_admin', 'chief_justice'].includes(user.role) && (
          <Link to="/assignments" className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-navy-900 hover:border-navy-300">
            <LayoutDashboard className="h-4 w-4 text-indigo-700" /> {t('navAssignments')}
          </Link>
        )}
        <Link to="/hearings" className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-navy-900 hover:border-navy-300">
          <CalendarClock className="h-4 w-4 text-navy-700" /> {t('navHearings')}
        </Link>
        <Link to="/judgments" className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-navy-900 hover:border-navy-300">
          <Gavel className="h-4 w-4 text-gold-600" /> {t('navJudgments')}
        </Link>
        <Link to="/appeals" className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-navy-900 hover:border-navy-300">
          <Scale className="h-4 w-4 text-violet-700" /> {t('navAppeals')}
        </Link>
      </div>

      {/* Charts */}
      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-5">
        <Card className="p-5 xl:col-span-3">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-navy-900">{t('casesByCourtLevel')}</h2>
            <DemoTag lang={lang} />
          </div>
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={levelChart} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} interval={0} angle={0} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip />
                <Bar dataKey="cases" fill="#0B1F3A" radius={[6, 6, 0, 0]} name={lang === 'so' ? 'Kiisaska' : 'Cases'}>
                  {levelChart.map((entry, idx) => (
                    <Cell key={entry.name} fill={idx === 2 ? '#C59B3F' : CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card className="p-5 xl:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-navy-900">{t('casesByCategory')}</h2>
            <DemoTag lang={lang} />
          </div>
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={categoryChart} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={88} label={({ name, value }) => `${name}: ${value}`}>
                  {categoryChart.map((entry, idx) => (
                    <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} stroke="#fff" strokeWidth={2} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Panels */}
      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-navy-900">
              <CalendarClock className="h-5 w-5 text-navy-700" /> {t('upcomingHearingsPanel')}
            </h2>
            <Link to="/hearings" className="text-xs font-semibold text-navy-700 hover:underline">
              {t('viewDetails')} →
            </Link>
          </div>
          {data.upcoming_hearings.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">{t('noRecords')}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.upcoming_hearings.map((h) => (
                <li key={h.id} className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-navy-900">{h.case_number}</p>
                    <StatusBadge value={h.status} label={enumLabel('hearingStatus', h.status)} />
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-sm text-slate-600">{pick(h.case_title_so, h.case_title_en)}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {formatDateOnly(h.scheduled_date)} · {h.scheduled_time?.slice(0, 5)} EAT · {pick(h.court_name_so, h.court_name_en)} · {h.courtroom}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-navy-900">
              <Gavel className="h-5 w-5 text-navy-700" /> {t('recentJudgmentsPanel')}
            </h2>
            <Link to="/judgments" className="text-xs font-semibold text-navy-700 hover:underline">
              {t('viewDetails')} →
            </Link>
          </div>
          {data.recent_judgments.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">{t('noRecords')}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.recent_judgments.map((j) => (
                <li key={j.id} className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-navy-900">{j.judgment_number}</p>
                    <StatusBadge value={j.status} label={enumLabel('judgmentStatus', j.status)} />
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-sm text-slate-600">{pick(j.title_so, j.title_en)}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {j.case_number} · {pick(j.presiding_judge_name_so, j.presiding_judge_name_en)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-navy-900">
              <Scale className="h-5 w-5 text-navy-700" /> {t('pendingAppealsPanel')}
            </h2>
            <Link to="/appeals" className="text-xs font-semibold text-navy-700 hover:underline">
              {t('viewDetails')} →
            </Link>
          </div>
          {data.pending_appeals.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">{t('noRecords')}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.pending_appeals.map((a) => (
                <li key={a.id} className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-navy-900">{a.appeal_number}</p>
                    <StatusBadge value={a.status} label={enumLabel('appealStatus', a.status)} />
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-sm text-slate-600">{pick(a.original_case_title_so, a.original_case_title_en)}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {pick(a.originating_court_name_so, a.originating_court_name_en)} → {pick(a.appellate_court_name_so, a.appellate_court_name_en)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {can('audit:view') && (
        <Card className="mt-6 p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-navy-900">{t('recentAuditPanel')}</h2>
            <Link to="/audit-logs" className="text-xs font-semibold text-navy-700 hover:underline">
              {t('viewDetails')} →
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-3 font-semibold">{t('timestamp')}</th>
                  <th className="py-2 pr-3 font-semibold">{t('actor')}</th>
                  <th className="py-2 pr-3 font-semibold">{t('action')}</th>
                  <th className="py-2 font-semibold">{t('outcome')}</th>
                </tr>
              </thead>
              <tbody>
                {data.recent_audit.map((log) => (
                  <tr key={log.id} className="border-b border-slate-100 last:border-0">
                    <td className="whitespace-nowrap py-2 pr-3 text-slate-600">{formatDateTime(log.occurred_at)}</td>
                    <td className="whitespace-nowrap py-2 pr-3 font-medium text-navy-900">{log.actor_username}</td>
                    <td className="py-2 pr-3 font-mono text-xs text-slate-700">{log.action}</td>
                    <td className="py-2">
                      <StatusBadge value={log.outcome} label={enumLabel('outcome', log.outcome)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-400">
            <Archive className="h-3.5 w-3.5" /> {lang === 'so' ? 'Diiwaanka hubinta waxaa xaqiijin kara oo keliya maamulaha nidaamka / guddoomiyaha.' : 'Chain verification is restricted to System Administrator / Chief Justice.'}
          </p>
        </Card>
      )}
    </div>
  );
}
