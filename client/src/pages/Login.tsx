import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { getRuntimeHealth } from '../lib/dbStatus.js';
import { KeyRound, Loader2, Scale, ShieldCheck, User } from 'lucide-react';
import { ALL_ROLES, ROLE_DEFINITIONS } from '@rcms/shared';
import { useAuth } from '../lib/auth.js';
import { useLang } from '../lib/i18n.js';
import { AlertBox, PrimaryButton, Field, TextInput } from '../components/ui.js';

const DEMO_USERNAMES: Record<string, string> = {
  system_admin: 'admin.demo',
  chief_justice: 'chiefjustice.demo',
  court_admin: 'courtadmin.demo',
  judge: 'judge.demo',
  court_clerk: 'clerk.demo',
  records_officer: 'records.demo',
};

export const DEMO_PASSWORD_DISPLAY = 'Demo@RCMS2026!';

export default function LoginPage() {
  const { login } = useAuth();
  const { lang, setLang, t, pick } = useLang();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dbOnline, setDbOnline] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void getRuntimeHealth().then((health) => {
      if (cancelled) return;
      setDbOnline(health.online);
      setDemoMode(health.demoMode);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(username.trim(), password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const fill = (u: string) => {
    setUsername(u);
    setPassword(DEMO_PASSWORD_DISPLAY);
    setError(null);
  };

  return (
    <div className="min-h-screen bg-navy-950">
      <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
        {/* Left institutional panel */}
        <section className="relative hidden overflow-hidden bg-navy-900 lg:flex lg:flex-col lg:justify-between">
          <div
            className="pointer-events-none absolute inset-0 opacity-[0.07]"
            style={{
              backgroundImage:
                'repeating-linear-gradient(45deg, #fff 0, #fff 1px, transparent 1px, transparent 14px), repeating-linear-gradient(-45deg, #fff 0, #fff 1px, transparent 1px, transparent 14px)',
            }}
          />
          <div className="relative px-10 pt-10 xl:px-14">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gold-500 text-navy-950 shadow-lg">
                <Scale className="h-7 w-7" />
              </div>
              <div>
                <p className="font-display text-xl font-bold text-white">{t('appName')}</p>
                <p className="text-xs tracking-wide text-navy-100/80">{t('appSubtitle')}</p>
              </div>
            </div>
            <div className="mt-3 h-0.5 w-24 bg-gold-500" />
          </div>

          <div className="relative px-10 xl:px-14">
            <h2 className="max-w-xl font-display text-4xl font-bold leading-snug text-white">
              {lang === 'so' ? 'Cadaalad, Nidaam & Diiwaanno Sugan' : 'Justice, Order & Secure Records'}
            </h2>
            <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-navy-100/90">
              {lang === 'so'
                ? 'Nidaamka Maamulka Maxkamadda Gobolka (RCMS) wuxuu maamulaa diiwaangelinta kiisaska, dhageysiga, go\'aannada garsoorayaasha idman, racfaannada, iyo kaydka taariikhiga ah ee Maxkamadaha Gobolka Sool.'
                : 'The Regional Court Management System (RCMS) administers case registration, hearings, judgments by authorized judicial officers, appeals, and historical archives for the courts of Sool Region.'}
            </p>
            <ul className="mt-6 space-y-2.5 text-sm text-navy-100/90">
              {(lang === 'so'
                ? [
                    'Maxkamadaha Degmooyinka, Maxkamadda Gobolka & Maxkamadda Racfaanka',
                    'Xakameyn adag oo RBAC + kiisaska qarsoon (default-deny)',
                    'Diiwaanka hubinta oo SHA-256 hash-chained ah, aan la beddeli karin',
                    'Kayd dukumenti oo sugan oo leh SHA-256 integrity verification',
                  ]
                : [
                    'District Courts, Regional Court & Court of Appeal workflows',
                    'Strict RBAC with default-deny confidential case controls',
                    'Immutable SHA-256 hash-chained audit trail',
                    'Secure document storage with SHA-256 integrity verification',
                  ]
              ).map((line) => (
                <li key={line} className="flex items-start gap-2.5">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-gold-400" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="relative px-10 pb-10 xl:px-14">
            <div className="rounded-xl border border-gold-500/40 bg-white/5 px-4 py-3">
              {demoMode && (
                <>
                  <p className="text-[11px] font-bold tracking-[0.14em] text-gold-400">{t('demoBadge')}</p>
                  <p className="mt-1 text-[13px] leading-relaxed text-navy-100">{t('demoBannerText')}</p>
                </>
              )}
              <p className="mt-1 text-[13px] leading-relaxed text-navy-100/80">{t('supremeCourtNotice')}</p>
            </div>
            <div className="mt-4 flex items-center gap-2 text-xs text-navy-100/70">
              <span className={`h-2 w-2 rounded-full ${dbOnline ? 'bg-emerald-400' : 'bg-amber-400'}`} />
              {dbOnline ? t('systemStatusOnline') : t('systemStatusOffline')}
            </div>
          </div>
        </section>

        {/* Right form panel */}
        <section className="flex items-center justify-center bg-ivory px-4 py-10 sm:px-8">
          <div className="w-full max-w-[520px]">
            <div className="mb-5 flex items-center justify-between lg:hidden">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-navy-900 text-gold-400">
                  <Scale className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-display text-sm font-bold text-navy-900">{t('appShortName')}</p>
                  <p className="text-[11px] text-slate-500">{t('jurisdiction')}</p>
                </div>
              </div>
              {demoMode && (
                <span className="rounded-full border border-gold-500 bg-gold-100 px-2.5 py-1 text-[10px] font-bold tracking-wider text-gold-600">
                  {t('demoBadge')}
                </span>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xl sm:p-8">
              <h1 className="font-display text-[22px] font-bold text-navy-900">{t('loginTitle')}</h1>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{t('loginSubtitle')}</p>
              <div className="mt-3 h-0.5 w-14 bg-gold-500" />

              <div className="mt-4 flex items-center justify-between rounded-lg bg-navy-50 px-3 py-2">
                <span className="text-xs font-semibold text-navy-900">
                  {lang === 'so' ? 'Luqadda Nidaamka' : 'System Language'} <span className="font-normal text-slate-500">(SO = default)</span>
                </span>
                <div className="flex overflow-hidden rounded-md border border-slate-300 text-xs font-bold">
                  <button onClick={() => setLang('so')} className={`px-3 py-1.5 ${lang === 'so' ? 'bg-navy-900 text-white' : 'bg-white text-slate-600'}`}>SO</button>
                  <button onClick={() => setLang('en')} className={`px-3 py-1.5 ${lang === 'en' ? 'bg-navy-900 text-white' : 'bg-white text-slate-600'}`}>EN</button>
                </div>
              </div>

              {error && (
                <div className="mt-4">
                  <AlertBox kind="error">{error}</AlertBox>
                </div>
              )}

              <form onSubmit={onSubmit} className="mt-5 space-y-4">
                <Field label={t('usernameLabel')} required>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <TextInput
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder={t('usernamePlaceholder')}
                      autoComplete="username"
                      className="pl-9"
                      required
                    />
                  </div>
                </Field>
                <Field label={t('passwordLabel')} required>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <TextInput
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t('passwordPlaceholder')}
                      autoComplete="current-password"
                      className="pl-9"
                      required
                    />
                  </div>
                </Field>
                <PrimaryButton type="submit" disabled={busy} className="w-full py-2.5">
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  {busy ? t('signingIn') : t('signInButton')}
                </PrimaryButton>
              </form>

              <p className="mt-4 flex items-start gap-2 text-[12px] leading-relaxed text-slate-500">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" />
                {t('loginFooterLegal')}
              </p>
            </div>

            {/* DEMO accounts — only rendered when the server reports DEMO mode enabled. */}
            {demoMode && (
              <div className="mt-5 rounded-2xl border border-gold-500/50 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-[15px] font-bold text-navy-900">{t('demoAccountsTitle')}</h2>
                <span className="rounded bg-gold-100 px-2 py-0.5 text-[10px] font-bold tracking-wider text-gold-600">
                  {lang === 'so' ? 'FURAHU: ' : 'PASSWORD: '}{DEMO_PASSWORD_DISPLAY}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">{t('demoAccountsSubtitle')}</p>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {ALL_ROLES.map((role) => {
                  const def = ROLE_DEFINITIONS[role];
                  const usernameForRole = DEMO_USERNAMES[role];
                  const active = username.trim() === usernameForRole;
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() => fill(usernameForRole)}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left transition ${
                        active ? 'border-gold-500 bg-gold-100/50' : 'border-slate-200 hover:border-navy-700 hover:bg-navy-50'
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-semibold text-navy-900">{pick(def.label_so, def.label_en)}</span>
                        <span className="block truncate text-[11px] text-slate-500">@{usernameForRole}</span>
                      </span>
                      <span className="shrink-0 rounded bg-navy-900 px-2 py-1 text-[10px] font-bold text-white">{t('fillCredentials')}</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
                {lang === 'so'
                  ? 'Tusaalo: isku day clerk.demo si aad u aragto xannibaadda kiisaska qarsoon, ka dib judge.demo si aad u aragto gelitaanka la idmay.'
                  : 'Try clerk.demo to see confidential-case blocking, then judge.demo to see authorized access. Admins cannot approve judgments.'}
              </p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
