import { useState, type ReactNode } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Archive,
  BarChart3,
  Building2,
  CalendarClock,
  ClipboardCheck,
  FileText,
  Gavel,
  LayoutDashboard,
  LogOut,
  Menu,
  Scale,
  ScrollText,
  Settings as SettingsIcon,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { ROLE_DEFINITIONS, type Permission, type UserRole } from '@rcms/shared';
import { useAuth } from '../lib/auth.js';
import { useLang } from '../lib/i18n.js';
import { useDemoMode } from '../lib/useDemoMode.js';

interface NavItem {
  to: string;
  labelKey:
    | 'navDashboard'
    | 'navCourts'
    | 'navUsers'
    | 'navCases'
    | 'navRegistrarReview'
    | 'navAssignments'
    | 'navHearings'
    | 'navJudgments'
    | 'navAppeals'
    | 'navArchives'
    | 'navReports'
    | 'navAuditLogs'
    | 'navSettings';
  icon: ReactNode;
  permission: Permission;
  /** Optional extra restriction: the RBAC permission alone is not enough. */
  roles?: UserRole[];
}

const SECTIONS: Array<{ titleKey: 'navOverview' | 'navAdministration' | 'navJudicial' | 'navRecordsOversight' | 'navSystem'; items: NavItem[] }> = [
  {
    titleKey: 'navOverview',
    items: [{ to: '/', labelKey: 'navDashboard', icon: <LayoutDashboard className="h-[18px] w-[18px]" />, permission: 'dashboard:view' }],
  },
  {
    titleKey: 'navAdministration',
    items: [
      { to: '/courts', labelKey: 'navCourts', icon: <Building2 className="h-[18px] w-[18px]" />, permission: 'courts:view' },
      { to: '/users', labelKey: 'navUsers', icon: <Users className="h-[18px] w-[18px]" />, permission: 'users:view' },
    ],
  },
  {
    titleKey: 'navJudicial',
    items: [
      { to: '/cases', labelKey: 'navCases', icon: <FileText className="h-[18px] w-[18px]" />, permission: 'cases:view' },
      {
        to: '/review',
        labelKey: 'navRegistrarReview',
        icon: <ClipboardCheck className="h-[18px] w-[18px]" />,
        permission: 'cases:update',
        roles: ['court_clerk', 'court_admin', 'chief_justice'],
      },
      {
        to: '/assignments',
        labelKey: 'navAssignments',
        icon: <UserCheck className="h-[18px] w-[18px]" />,
        permission: 'cases:update',
        roles: ['court_admin', 'chief_justice'],
      },
      { to: '/hearings', labelKey: 'navHearings', icon: <CalendarClock className="h-[18px] w-[18px]" />, permission: 'hearings:view' },
      { to: '/judgments', labelKey: 'navJudgments', icon: <Gavel className="h-[18px] w-[18px]" />, permission: 'judgments:view' },
      { to: '/appeals', labelKey: 'navAppeals', icon: <Scale className="h-[18px] w-[18px]" />, permission: 'appeals:view' },
    ],
  },
  {
    titleKey: 'navRecordsOversight',
    items: [
      { to: '/archives', labelKey: 'navArchives', icon: <Archive className="h-[18px] w-[18px]" />, permission: 'archives:view' },
      { to: '/reports', labelKey: 'navReports', icon: <BarChart3 className="h-[18px] w-[18px]" />, permission: 'reports:view' },
      { to: '/audit-logs', labelKey: 'navAuditLogs', icon: <ScrollText className="h-[18px] w-[18px]" />, permission: 'audit:view' },
    ],
  },
  {
    titleKey: 'navSystem',
    items: [{ to: '/settings', labelKey: 'navSettings', icon: <SettingsIcon className="h-[18px] w-[18px]" />, permission: 'settings:view' }],
  },
];

export default function Layout() {
  const demoMode = useDemoMode();
  const { user, logout, can } = useAuth();
  const { lang, setLang, t, pick } = useLang();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const roleLabel = user ? pick(ROLE_DEFINITIONS[user.role].label_so, ROLE_DEFINITIONS[user.role].label_en) : '';
  const displayName = user ? pick(user.full_name_so, user.full_name_en) : '';

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Brand */}
      <div className="border-b border-white/10 px-5 pb-5 pt-6">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-gold-500 text-navy-950 shadow">
            <Scale className="h-6 w-6" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate font-display text-[15px] font-bold leading-tight text-white">{t('appShortName')}</p>
              <p className="truncate text-[11px] leading-tight text-navy-100/80">{t('appSubtitle')}</p>
            </div>
          )}
        </div>
        {!collapsed && demoMode && (
          <div className="mt-4 rounded-lg border border-gold-500/40 bg-white/5 px-3 py-2">
            <p className="text-[10px] font-bold tracking-[0.14em] text-gold-400">{t('demoBadge')}</p>
            <p className="mt-0.5 text-[11px] leading-snug text-navy-100/90">
              {lang === 'so' ? 'Xogta abuurka ah oo tusaale ah — maaha diiwaanno dhab ah.' : 'Fictitious demonstration data — not real court records.'}
            </p>
          </div>
        )}
      </div>

      {/* Nav */}
      <nav className="flex-1 overflow-y-auto px-3 py-4">
        {SECTIONS.map((section) => {
          const visible = section.items.filter(
            (item) => can(item.permission) && (!item.roles || (user ? item.roles.includes(user.role) : false))
          );
          if (!visible.length) return null;
          return (
            <div key={section.titleKey} className="mb-4">
              {!collapsed && (
                <p className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-gold-400/90">{t(section.titleKey)}</p>
              )}
              <ul className="space-y-1">
                {visible.map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.to === '/'}
                      onClick={() => setMobileOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                          isActive
                            ? 'bg-white text-navy-900 shadow-sm'
                            : 'text-navy-100 hover:bg-white/10 hover:text-white'
                        } ${collapsed ? 'justify-center px-2' : ''}`
                      }
                      title={collapsed ? t(item.labelKey) : undefined}
                    >
                      <span className="shrink-0">{item.icon}</span>
                      {!collapsed && <span className="truncate">{t(item.labelKey)}</span>}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </nav>

      {/* User / collapse */}
      <div className="border-t border-white/10 px-4 py-4">
        {!collapsed && user && (
          <div className="mb-3 rounded-lg bg-white/5 px-3 py-2.5">
            <p className="flex items-center gap-1.5 text-[13px] font-semibold text-white">
              {displayName}
              {user.confidential_clearance && <ShieldCheck className="h-4 w-4 text-gold-400" aria-label={t('authorizedClearance')} />}
            </p>
            <p className="text-[11px] text-navy-100/80">{roleLabel}</p>
            <p className="text-[11px] text-navy-100/60">@{user.username}</p>
          </div>
        )}
        <button
          onClick={() => setCollapsed((v) => !v)}
          className="hidden w-full items-center justify-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-xs font-medium text-navy-100 transition hover:bg-white/10 lg:flex"
        >
          {collapsed ? (lang === 'so' ? 'Ballaadhi' : 'Expand') : lang === 'so' ? 'Hoos-ucing' : 'Collapse'}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-ivory">
      {/* Desktop sidebar */}
      <aside className={`sticky top-0 hidden h-screen shrink-0 bg-navy-900 shadow-xl transition-all lg:block ${collapsed ? 'w-[76px]' : 'w-[280px]'}`}>
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-[60] lg:hidden">
          <div className="absolute inset-0 bg-navy-950/60" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[280px] bg-navy-900 shadow-2xl">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3 z-10 rounded-lg p-1.5 text-white hover:bg-white/10"
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 shadow-[0_1px_0_rgba(197,155,63,0.35)] backdrop-blur">
          <div className="flex items-center gap-3 px-4 py-2.5 sm:px-6">
            <button onClick={() => setMobileOpen(true)} className="rounded-lg p-2 text-navy-900 hover:bg-navy-50 lg:hidden" aria-label="Open menu">
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-[15px] font-bold text-navy-900">{t('judiciaryAdmin')}</p>
              <p className="truncate text-[11px] text-slate-500">
                {t('jurisdiction')} · {lang === 'so' ? 'Waqtiga: EAT (UTC+3)' : 'Timezone: EAT (UTC+3)'}
              </p>
            </div>
            {demoMode && (
              <span className="hidden items-center rounded-full border border-gold-500 bg-gold-100 px-3 py-1 text-[11px] font-bold tracking-wider text-gold-600 sm:inline-flex">
                {t('demoBadge')}
              </span>
            )}
            {/* Language switcher — Somali default */}
            <div className="flex overflow-hidden rounded-lg border border-slate-300 text-xs font-bold" role="group" aria-label="Language / Luqadda">
              <button
                onClick={() => setLang('so')}
                className={`px-3 py-1.5 transition ${lang === 'so' ? 'bg-navy-900 text-white' : 'bg-white text-slate-600 hover:bg-navy-50'}`}
              >
                SO
              </button>
              <button
                onClick={() => setLang('en')}
                className={`px-3 py-1.5 transition ${lang === 'en' ? 'bg-navy-900 text-white' : 'bg-white text-slate-600 hover:bg-navy-50'}`}
              >
                EN
              </button>
            </div>
            {user && (
              <div className="hidden items-center gap-2 md:flex">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-navy-900 font-display text-sm font-bold text-gold-400">
                  {displayName.charAt(0) || 'R'}
                </div>
                <div className="leading-tight">
                  <p className="max-w-[170px] truncate text-[13px] font-semibold text-navy-900">{displayName}</p>
                  <p className="max-w-[170px] truncate text-[11px] text-slate-500">{roleLabel}</p>
                </div>
              </div>
            )}
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-red-300 hover:text-red-700"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">{t('signOut')}</span>
            </button>
          </div>
          <div className="border-t border-amber-200 bg-amber-50 px-4 py-1.5 sm:px-6">
            <p className="text-[11px] font-medium leading-snug text-amber-900">
              {demoMode ? t('demoBannerText') : t('legalSafeguardBanner')}
              {demoMode && <span className="hidden md:inline"> · {t('legalSafeguardBanner')}</span>}
            </p>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>

        <footer className="border-t border-slate-200 bg-white px-6 py-3">
          <p className="text-center text-[11px] leading-relaxed text-slate-500">
            {t('judiciaryAdmin')} · {t('legalSafeguardBanner')}
          </p>
        </footer>
      </div>
    </div>
  );
}
