import { useEffect, useState, type FormEvent } from 'react';
import { Archive, DatabaseBackup, Globe2, KeyRound, Lock, Save, ShieldCheck } from 'lucide-react';
import { ALL_ROLES, ROLE_DEFINITIONS, type BackupRecord, type Permission, type SystemSettingItem } from '@rcms/shared';
import { api, type StorageMetrics } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatDateTime, useLang } from '../lib/i18n.js';
import { useDemoMode } from '../lib/useDemoMode.js';
import { AlertBox, BadgeCheckRow, Card, Field, FormActions, PageHeader, PrimaryButton, Spinner, StatusBadge, TextInput, useToasts } from '../components/ui.js';

type Tab = 'general' | 'security' | 'backup' | 'account';

export default function SettingsPage() {
  const demoMode = useDemoMode();
  const { t, lang, setLang, pick, enumLabel } = useLang();
  const { user, can, refresh } = useAuth();
  const toast = useToasts();
  const [tab, setTab] = useState<Tab>('general');
  const [settings, setSettings] = useState<SystemSettingItem[]>([]);
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [storage, setStorage] = useState<StorageMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);

  // Editable drafts
  const [maintenance, setMaintenance] = useState(false);
  const [announcementSo, setAnnouncementSo] = useState('');
  const [announcementEn, setAnnouncementEn] = useState('');
  const [maxFailedLogins, setMaxFailedLogins] = useState(5);
  const [lockoutMinutes, setLockoutMinutes] = useState(15);
  const [sessionTtl, setSessionTtl] = useState(8);
  const [pwdDraft, setPwdDraft] = useState({ current: '', next: '', confirm: '' });

  const canManage = can('settings:manage');
  const canBackup = can('backup:create');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [settingsRes, backupsRes] = await Promise.all([
        api.settings(),
        api.backups().catch(() => ({ backups: [] as BackupRecord[], storage: null as unknown as StorageMetrics })),
      ]);
      setSettings(settingsRes.settings);
      setBackups(backupsRes.backups);
      setStorage(backupsRes.storage);
      const notices = settingsRes.settings.find((s) => s.key === 'general.notices')?.value_json ?? {};
      setMaintenance(Boolean(notices.maintenance_mode));
      setAnnouncementSo(String(notices.custom_announcement_so ?? ''));
      setAnnouncementEn(String(notices.custom_announcement_en ?? ''));
      const security = settingsRes.settings.find((s) => s.key === 'security.policy')?.value_json ?? {};
      setMaxFailedLogins(Number(security.max_failed_logins ?? 5));
      setLockoutMinutes(Number(security.lockout_minutes ?? 15));
      setSessionTtl(Number(security.session_ttl_hours ?? 8));
    } catch (e) {
      setError(e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const saveGeneral = async () => {
    if (!canManage) return;
    setBusy(true);
    try {
      const current = settings.find((s) => s.key === 'general.notices')?.value_json ?? {};
      await api.updateSetting('general.notices', {
        ...current,
        maintenance_mode: maintenance,
        custom_announcement_so: announcementSo,
        custom_announcement_en: announcementEn,
      });
      toast.push('success', t('policySavedNotice'));
      await load();
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const saveSecurity = async () => {
    if (!canManage) return;
    setBusy(true);
    try {
      const current = settings.find((s) => s.key === 'security.policy')?.value_json ?? {};
      await api.updateSetting('security.policy', {
        ...current,
        max_failed_logins: Number(maxFailedLogins),
        lockout_minutes: Number(lockoutMinutes),
        session_ttl_hours: Number(sessionTtl),
        min_password_length: 10,
        require_alphanumeric: true,
        confidential_default_deny: true,
        audit_hash_chain_enabled: true,
      });
      toast.push('success', t('policySavedNotice'));
      await load();
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const onChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (pwdDraft.next !== pwdDraft.confirm) {
      toast.push('error', lang === 'so' ? 'Furaha cusub iyo xaqiijintu isma waafaqaan.' : 'New password and confirmation do not match.');
      return;
    }
    setBusy(true);
    try {
      await api.changePassword(pwdDraft.current, pwdDraft.next);
      toast.push('success', lang === 'so' ? 'Furaha waa la beddelay. Kooxaha kale waa la joojiyay.' : 'Password changed. Other sessions were revoked.');
      setPwdDraft({ current: '', next: '', confirm: '' });
      await refresh();
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const onBackup = async () => {
    setBackupBusy(true);
    try {
      const res = await api.createBackup();
      toast.push(
        'success',
        `${lang === 'so' ? 'Kayd xog waa la abuuray' : 'Backup created'}: ${res.backup.filename} (${res.backup.backup_type}) — SHA-256 ${res.backup.sha256_hash.slice(0, 16)}…`
      );
      setStorage(res.storage);
      await load();
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setBackupBusy(false);
    }
  };

  const settingValue = (key: string) => settings.find((s) => s.key === key);

  const tabs: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
    { id: 'general', label: t('tabGeneral'), icon: <Globe2 className="h-4 w-4" /> },
    { id: 'security', label: t('tabSecurity'), icon: <Lock className="h-4 w-4" /> },
    { id: 'backup', label: t('tabBackup'), icon: <DatabaseBackup className="h-4 w-4" /> },
    { id: 'account', label: t('tabMyAccount'), icon: <KeyRound className="h-4 w-4" /> },
  ];

  if (!user) return null;

  const myPermissions = ROLE_DEFINITIONS[user.role].permissions;

  return (
    <div>
      <PageHeader title={t('settingsTitle')} subtitle={t('settingsSubtitle')} />

      {error && <AlertBox kind="error">{error}</AlertBox>}

      <div className="flex flex-wrap gap-2" role="tablist">
        {tabs.map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id)}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${tab === item.id ? 'bg-navy-900 text-white shadow' : 'border border-slate-300 bg-white text-slate-700 hover:border-navy-700'}`}
          >
            {item.icon} {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <Spinner />
      ) : (
        <div className="mt-5">
          {tab === 'general' && (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <Card className="p-6">
                <h2 className="font-display text-lg font-bold text-navy-900">{lang === 'so' ? 'Luqadda & Gobolka' : 'Language & Region'}</h2>
                <div className="mt-2 h-0.5 w-12 bg-gold-500" />
                <div className="mt-5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{lang === 'so' ? 'Luqadda Hadda' : 'Current Language'}</p>
                  <div className="mt-2 flex gap-2">
                    <button
                      onClick={() => setLang('so')}
                      className={`rounded-lg px-4 py-2.5 text-sm font-bold transition ${lang === 'so' ? 'bg-navy-900 text-white shadow' : 'border border-slate-300 bg-white text-slate-700'}`}
                    >
                      Soomaali (SO) — {lang === 'so' ? 'default' : 'default'}
                    </button>
                    <button
                      onClick={() => setLang('en')}
                      className={`rounded-lg px-4 py-2.5 text-sm font-bold transition ${lang === 'en' ? 'bg-navy-900 text-white shadow' : 'border border-slate-300 bg-white text-slate-700'}`}
                    >
                      English (EN)
                    </button>
                  </div>
                  <p className="mt-3 text-sm leading-relaxed text-slate-500">
                    {lang === 'so'
                      ? 'Soomaaligu waa luqadda default-iga ah sida shuruudda nidaamka u dhigaysa. Doorashadaada waxaa lagu kaydiyaa browser-kaaga.'
                      : 'Somali is the system default language as required. Your choice is stored in your browser.'}
                  </p>
                </div>
                <dl className="mt-6 space-y-3 border-t border-slate-100 pt-5 text-sm">
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">{t('jurisdiction')}</dt>
                    <dd className="font-semibold text-navy-900">Sool Region, Somalia</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">{lang === 'so' ? 'Aaga Waqtiga' : 'Timezone'}</dt>
                    <dd className="font-mono font-semibold text-navy-900">Africa/Mogadishu (EAT UTC+3)</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">{lang === 'so' ? 'Deegaanka' : 'Environment'}</dt>
                    <dd>
                      <StatusBadge value="external_tracking_only" label={t('demoBadge')} />
                    </dd>
                  </div>
                </dl>
              </Card>

              <Card className="p-6">
                <h2 className="font-display text-lg font-bold text-navy-900">{lang === 'so' ? 'Ogeysiisyada Sharciga' : 'Legal Notices'}</h2>
                <div className="mt-2 h-0.5 w-12 bg-gold-500" />
                <div className="mt-4 space-y-3">
                  {demoMode && <AlertBox kind="warning">{t('demoBannerText')}</AlertBox>}
                  <AlertBox kind="info">{t('legalSafeguardBanner')}</AlertBox>
                  <AlertBox kind="info">{t('supremeCourtNotice')}</AlertBox>
                </div>
                <div className="mt-5 grid gap-4">
                  <Field label={`${lang === 'so' ? 'Ogeysiis Gaar ah' : 'Custom Announcement'} (SO)`}>
                    <TextInput value={announcementSo} onChange={(e) => setAnnouncementSo(e.target.value)} disabled={!canManage} />
                  </Field>
                  <Field label={`${lang === 'so' ? 'Ogeysiis Gaar ah' : 'Custom Announcement'} (EN)`}>
                    <TextInput value={announcementEn} onChange={(e) => setAnnouncementEn(e.target.value)} disabled={!canManage} />
                  </Field>
                  <label className="flex cursor-pointer items-center gap-3 text-sm font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={maintenance}
                      disabled={!canManage}
                      onChange={(e) => setMaintenance(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 accent-[#0B1F3A]"
                    />
                    {lang === 'so' ? 'Habka Dayactirka (maintenance_mode)' : 'Maintenance mode'}
                  </label>
                </div>
                {canManage ? (
                  <div className="mt-5 flex justify-end">
                    <PrimaryButton type="button" onClick={() => void saveGeneral()} disabled={busy}>
                      <Save className="h-4 w-4" /> {t('save')}
                    </PrimaryButton>
                  </div>
                ) : (
                  <p className="mt-4 text-xs text-slate-400">{lang === 'so' ? 'Beddelashada dejinta waxay u baahan tahay ogolaanshaha settings:manage (Maamulaha Nidaamka oo keliya).' : 'Changing settings requires settings:manage (System Administrator only).'}</p>
                )}
                {settingValue('general.localization') && (
                  <p className="mt-4 break-all rounded bg-navy-50 px-3 py-2 font-mono text-[11px] text-slate-500">
                    general.localization = {JSON.stringify(settingValue('general.localization')?.value_json)}
                  </p>
                )}
              </Card>
            </div>
          )}

          {tab === 'security' && (
            <Card className="p-6">
              <h2 className="flex items-center gap-2 font-display text-lg font-bold text-navy-900">
                <ShieldCheck className="h-5 w-5 text-navy-700" /> {t('tabSecurity')}
              </h2>
              <div className="mt-2 h-0.5 w-12 bg-gold-500" />
              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field label={lang === 'so' ? 'Isku-day Guuldarro ee ugu badan (lockout)' : 'Max failed logins before lockout'}>
                  <TextInput type="number" min={1} max={20} value={maxFailedLogins} onChange={(e) => setMaxFailedLogins(Number(e.target.value))} disabled={!canManage} />
                </Field>
                <Field label={lang === 'so' ? 'Muddada Xidhidhka (daqiiqo)' : 'Lockout duration (minutes)'}>
                  <TextInput type="number" min={1} max={1440} value={lockoutMinutes} onChange={(e) => setLockoutMinutes(Number(e.target.value))} disabled={!canManage} />
                </Field>
                <Field label={lang === 'so' ? 'Muddada Fadhiga (saacado)' : 'Session TTL (hours)'}>
                  <TextInput type="number" min={1} max={72} value={sessionTtl} onChange={(e) => setSessionTtl(Number(e.target.value))} disabled={!canManage} />
                </Field>
              </div>
              <ul className="mt-6 grid grid-cols-1 gap-2.5 text-sm text-slate-600 md:grid-cols-2">
                {[
                  lang === 'so' ? 'Furaha: ugu yaraan 10 xarar, xaraf + lambar (scrypt hashing)' : 'Passwords: minimum 10 chars, letters + numbers (scrypt hashing)',
                  lang === 'so' ? 'Kiisaska qarsoon: default-deny — fasax gaar ah ayaa loo baahan yahay' : 'Confidential cases: default-deny — explicit per-case authorization required',
                  lang === 'so' ? 'Go\'aannada: Garsoore / Guddoomiye oo keliya (judicial exclusivity)' : 'Judgments: Judges / Chief Justice only (judicial exclusivity)',
                  lang === 'so' ? 'Diiwaanka hubinta: SHA-256 hash chain, append-only' : 'Audit log: SHA-256 hash chain, append-only',
                  lang === 'so' ? 'Dukumentiyada: kaydin gaar ah + SHA-256 verification' : 'Documents: private storage + SHA-256 verification',
                  lang === 'so' ? 'Fadhiyada: HttpOnly + SameSite=Lax cookies, PostgreSQL-backed' : 'Sessions: HttpOnly + SameSite=Lax cookies, PostgreSQL-backed',
                ].map((line) => (
                  <li key={line} className="rounded-lg bg-navy-50 px-3.5 py-2.5 leading-relaxed">
                    {line}
                  </li>
                ))}
              </ul>
              {canManage ? (
                <div className="mt-5 flex justify-end">
                  <PrimaryButton type="button" onClick={() => void saveSecurity()} disabled={busy}>
                    <Save className="h-4 w-4" /> {t('save')} — {t('tabSecurity')}
                  </PrimaryButton>
                </div>
              ) : (
                <p className="mt-4 text-xs text-slate-400">{lang === 'so' ? 'Waxaad arki kartaa siyaasadda, laakiin beddelashadu waxay u baahan tahay settings:manage.' : 'You may view the policy, but changes require settings:manage.'}</p>
              )}
            </Card>
          )}

          {tab === 'backup' && (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <div className="space-y-4">
                <Card className="p-6">
                  <h2 className="flex items-center gap-2 font-display text-lg font-bold text-navy-900">
                    <DatabaseBackup className="h-5 w-5 text-navy-700" /> {t('backupArchitectureTitle')}
                  </h2>
                  <div className="mt-2 h-0.5 w-12 bg-gold-500" />
                  <p className="mt-4 text-sm leading-relaxed text-slate-600">
                    {lang === 'so'
                      ? 'Kaydka xogta wuxuu isticmaalaa PostgreSQL pg_dump (custom format) marka binary-ku diyaar yahay, haddii kale structured JSON snapshot oo aan password hashes lahayn. Fayl kasta waxaa loo xisaabiyaa SHA-256 waxaana lagu qoraa Diiwaanka Hubinta. Deegaanka wax-soo-saarka: jadwal habeenimo (02:00 EAT), haynta 30 maalmood, AES-256 at-rest, nuqul offsite, RPO 24h / RTO 4h.'
                      : 'Backups use native PostgreSQL pg_dump (custom format) when available, otherwise a structured JSON snapshot with password hashes excluded. Every file is SHA-256 checksummed and audit-logged. Production target: nightly schedule (02:00 EAT), 30-day retention, AES-256 at rest, offsite replication, RPO 24h / RTO 4h.'}
                  </p>
                  {canBackup ? (
                    <div className="mt-5">
                      <PrimaryButton type="button" onClick={() => void onBackup()} disabled={backupBusy}>
                        <Archive className="h-4 w-4" /> {backupBusy ? t('loading') : t('runBackupNow')}
                      </PrimaryButton>
                    </div>
                  ) : (
                    <AlertBox kind="info">
                      <span>{lang === 'so' ? 'Abusrinta kayd xog waxay u baahan tahay ogolaanshaha backup:create (Maamulaha Nidaamka).' : 'Creating backups requires backup:create permission (System Administrator).'}</span>
                    </AlertBox>
                  )}
                </Card>

                <Card className="p-6">
                  <h2 className="flex items-center gap-2 font-display text-lg font-bold text-navy-900">
                    <Lock className="h-5 w-5 text-navy-700" /> {t('storageArchitectureTitle')}
                  </h2>
                  <div className="mt-2 h-0.5 w-12 bg-gold-500" />
                  {storage ? (
                    <dl className="mt-4 space-y-2.5 text-sm">
                      <div className="flex justify-between gap-4">
                        <dt className="text-slate-500">{lang === 'so' ? 'Faylasha Dukumentiyada (private)' : 'Document files (private)'}</dt>
                        <dd className="font-semibold text-navy-900">{storage.documentFileCount}</dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-slate-500">{lang === 'so' ? 'Wadarta xajmiga dukumentiyada' : 'Total document size'}</dt>
                        <dd className="font-semibold text-navy-900">{(storage.totalDocumentBytes / 1024).toFixed(1)} KB</dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-slate-500">{lang === 'so' ? 'Faylasha kaydka xogta' : 'Backup files'}</dt>
                        <dd className="font-semibold text-navy-900">{storage.backupFileCount}</dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-slate-500">{lang === 'so' ? 'Xajmiga ugu sarreeya ee soo-gelinta' : 'Max upload size'}</dt>
                        <dd className="font-semibold text-navy-900">{storage.maxUploadMb} MB</dd>
                      </div>
                      <p className="break-all rounded bg-navy-50 px-3 py-2 font-mono text-[11px] text-slate-500">docs: {storage.documentsDir}</p>
                      <p className="break-all rounded bg-navy-50 px-3 py-2 font-mono text-[11px] text-slate-500">backups: {storage.backupsDir}</p>
                    </dl>
                  ) : (
                    <p className="mt-4 text-sm text-slate-500">{t('noRecords')}</p>
                  )}
                  <p className="mt-4 text-sm leading-relaxed text-slate-500">
                    {lang === 'so'
                      ? 'Dukumentiyadu waxay ku kaydsan yihiin server-ka oo keliya oo leh magacyo UUID ah (0700/0600 permissions), weligoodna bannaanka looma geliyo URL dadweynaha. Soo-dejintu waxay hubisaa ogolaanshaha + waxay diiwaangelisaa hubinta.'
                      : 'Documents live only on the server under random UUID names (0700/0600 permissions) and are never exposed via public URLs. Downloads re-check authorization and are audit-logged.'}
                  </p>
                </Card>
              </div>

              <Card className="overflow-hidden">
                <div className="border-b border-slate-100 px-6 py-4">
                  <h2 className="font-display text-lg font-bold text-navy-900">{lang === 'so' ? 'Diiwaanka Kaydyada Xogta' : 'Backup Records'}</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] text-left text-sm">
                    <thead className="bg-navy-50 text-[11px] uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-5 py-2.5 font-semibold">{lang === 'so' ? 'Faylka' : 'File'}</th>
                        <th className="px-5 py-2.5 font-semibold">{lang === 'so' ? 'Nooca' : 'Type'}</th>
                        <th className="px-5 py-2.5 font-semibold">{t('status')}</th>
                        <th className="px-5 py-2.5 font-semibold">{t('date')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {backups.map((b) => (
                        <tr key={b.id} className="border-b border-slate-100 last:border-0">
                          <td className="max-w-[220px] px-5 py-3">
                            <span className="block truncate font-mono text-xs font-semibold text-navy-900">{b.filename}</span>
                            <span className="block truncate font-mono text-[10px] text-slate-400">SHA-256 {b.sha256_hash.slice(0, 16)}… · {(b.file_size_bytes / 1024).toFixed(1)} KB</span>
                          </td>
                          <td className="px-5 py-3 text-xs text-slate-600">{enumLabel('backupType', b.backup_type)}</td>
                          <td className="px-5 py-3">
                            <StatusBadge value={b.status} label={b.status === 'completed' ? (lang === 'so' ? 'La dhammeeyay' : 'Completed') : b.status} />
                          </td>
                          <td className="whitespace-nowrap px-5 py-3 text-xs text-slate-500">{formatDateTime(b.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {backups.length === 0 && <p className="px-5 py-8 text-center text-sm text-slate-500">{lang === 'so' ? 'Wali kayd xog lama qaadan. Isticmaal "Qaad Kayd Xog oo Hadda".' : 'No backups yet. Use "Create Database Backup Now".'}</p>}
                </div>
              </Card>
            </div>
          )}

          {tab === 'account' && (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <Card className="p-6">
                <h2 className="font-display text-lg font-bold text-navy-900">{lang === 'so' ? 'Akoonkayga' : 'My Account'}</h2>
                <div className="mt-2 h-0.5 w-12 bg-gold-500" />
                <dl className="mt-5 space-y-3 text-sm">
                  <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                    <dt className="text-slate-500">{lang === 'so' ? 'Magaca' : 'Name'}</dt>
                    <dd className="font-semibold text-navy-900">{pick(user.full_name_so, user.full_name_en)}</dd>
                  </div>
                  <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                    <dt className="text-slate-500">{t('username')}</dt>
                    <dd className="font-mono font-semibold text-navy-900">@{user.username}</dd>
                  </div>
                  <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                    <dt className="text-slate-500">{t('role')}</dt>
                    <dd className="font-semibold text-navy-900">{pick(ROLE_DEFINITIONS[user.role].label_so, ROLE_DEFINITIONS[user.role].label_en)}</dd>
                  </div>
                  <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                    <dt className="text-slate-500">{t('assignedCourt')}</dt>
                    <dd className="font-semibold text-navy-900">{pick(user.court_name_so, user.court_name_en) ?? '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">{t('authorizedClearance')}</dt>
                    <dd className="font-semibold text-navy-900">{user.confidential_clearance ? t('yes') : t('no')}</dd>
                  </div>
                </dl>

                <form onSubmit={onChangePassword} className="mt-6 space-y-4 border-t border-slate-100 pt-5">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-navy-900">
                    <KeyRound className="h-4 w-4" /> {t('changePassword')}
                  </h3>
                  <Field label={t('currentPassword')} required>
                    <TextInput type="password" value={pwdDraft.current} onChange={(e) => setPwdDraft({ ...pwdDraft, current: e.target.value })} required autoComplete="current-password" />
                  </Field>
                  <Field label={t('newPassword')} required hint={lang === 'so' ? 'Ugu yaraan 10 xarar, xaraf + lambar' : 'Minimum 10 characters, letters + numbers'}>
                    <TextInput type="password" value={pwdDraft.next} onChange={(e) => setPwdDraft({ ...pwdDraft, next: e.target.value })} required autoComplete="new-password" />
                  </Field>
                  <Field label={t('confirmPassword')} required>
                    <TextInput type="password" value={pwdDraft.confirm} onChange={(e) => setPwdDraft({ ...pwdDraft, confirm: e.target.value })} required autoComplete="new-password" />
                  </Field>
                  <div className="flex justify-end">
                    <PrimaryButton type="submit" disabled={busy}>
                      <KeyRound className="h-4 w-4" /> {t('changePassword')}
                    </PrimaryButton>
                  </div>
                </form>
              </Card>

              <Card className="p-6">
                <h2 className="font-display text-lg font-bold text-navy-900">{t('myPermissions')}</h2>
                <div className="mt-2 h-0.5 w-12 bg-gold-500" />
                <p className="mt-3 text-sm text-slate-500">
                  {pick(ROLE_DEFINITIONS[user.role].description_so, ROLE_DEFINITIONS[user.role].description_en)}
                </p>
                <div className="mt-4 max-h-[420px] overflow-y-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-sm">
                    <thead className="sticky top-0 bg-navy-900 text-white">
                      <tr>
                        <th className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wide">{t('permissionMatrix')}</th>
                        <th className="px-4 py-2.5 text-right text-xs font-semibold uppercase tracking-wide">{t('yes')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ALL_PERMISSIONS.map((perm) => (
                        <tr key={perm} className="border-b border-slate-100 last:border-0">
                          <td className="px-4 py-2 font-mono text-xs text-slate-700">{perm}</td>
                          <td className="px-4 py-2 text-right">
                            {myPermissions.includes(perm) ? (
                              <BadgeCheckRow ok label={t('yes')} />
                            ) : (
                              <BadgeCheckRow ok={false} label={t('no')} />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
                  {lang === 'so'
                    ? 'Server-ku waa kan hubiya ogolaanshaha — UI-ga qarinaya badhamada waa UX oo keliya, ma aha amni.'
                    : 'The server enforces permissions — hiding buttons in the UI is UX only, never security.'}
                </p>
              </Card>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const ALL_PERMISSIONS: Permission[] = [
  'dashboard:view',
  'courts:view',
  'courts:manage_local',
  'users:view',
  'users:create',
  'users:update',
  'users:manage_clearance',
  'cases:view',
  'cases:create',
  'cases:update',
  'cases:close_judicial',
  'cases:manage_confidential_access',
  'documents:upload',
  'documents:download',
  'documents:verify_integrity',
  'hearings:view',
  'hearings:schedule',
  'hearings:record_minutes',
  'judgments:view',
  'judgments:record',
  'judgments:approve',
  'appeals:view',
  'appeals:file',
  'appeals:adjudicate',
  'appeals:initiate_supreme_referral',
  'appeals:update_supreme_referral',
  'archives:view',
  'archives:create',
  'archives:upload_scan',
  'reports:view',
  'reports:export',
  'audit:view',
  'audit:verify_chain',
  'settings:view',
  'settings:manage',
  'backup:create',
];

export const _roles = ALL_ROLES;
