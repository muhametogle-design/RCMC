import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Ban, CheckCircle2, Pencil, Plus, Search, ShieldCheck } from 'lucide-react';
import { ALL_ROLES, ROLE_DEFINITIONS, type Court, type UserProfile } from '@rcms/shared';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatDateTime, useLang } from '../lib/i18n.js';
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

export default function UsersPage() {
  const { t, lang, pick, enumLabel } = useLang();
  const { user: currentUser, can } = useAuth();
  const toast = useToasts();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [courts, setCourts] = useState<Court[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    username: '',
    email: '',
    full_name_so: '',
    full_name_en: '',
    role: 'court_clerk',
    court_id: '',
    password: '',
    confidential_clearance: false,
    status: 'active',
  });

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('q', search.trim());
      if (roleFilter !== 'all') qs.set('role', roleFilter);
      const [usersRes, courtsRes] = await Promise.all([api.users(qs.toString() ? `?${qs.toString()}` : ''), api.courts()]);
      setUsers(usersRes.users);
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
  }, [roleFilter]);

  const localCourts = useMemo(() => courts, [courts]);
  const canCreate = can('users:create');
  const canUpdate = can('users:update');
  const isAdminLike = currentUser?.role === 'system_admin' || currentUser?.role === 'chief_justice';

  const openCreate = () => {
    setEditing(null);
    setForm({
      username: '',
      email: '',
      full_name_so: '',
      full_name_en: '',
      role: 'court_clerk',
      court_id: '',
      password: '',
      confidential_clearance: false,
      status: 'active',
    });
    setModalOpen(true);
  };

  const openEdit = (u: UserProfile) => {
    setEditing(u);
    setForm({
      username: u.username,
      email: u.email,
      full_name_so: u.full_name_so,
      full_name_en: u.full_name_en,
      role: u.role,
      court_id: u.court_id ?? '',
      password: '',
      confidential_clearance: u.confidential_clearance,
      status: u.status,
    });
    setModalOpen(true);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (editing) {
        await api.updateUser(editing.id, {
          full_name_so: form.full_name_so,
          full_name_en: form.full_name_en,
          email: form.email,
          court_id: form.court_id || null,
          ...(isAdminLike && form.role !== editing.role ? { role: form.role } : {}),
          ...(can('users:manage_clearance') && form.confidential_clearance !== editing.confidential_clearance
            ? { confidential_clearance: form.confidential_clearance }
            : {}),
          ...(form.status !== editing.status ? { status: form.status } : {}),
        });
        toast.push('success', lang === 'so' ? 'Isticmaaluhu waa la cusboonaysiiyay.' : 'User updated successfully.');
      } else {
        const created = await api.createUser({
          username: form.username,
          email: form.email,
          full_name_so: form.full_name_so,
          full_name_en: form.full_name_en,
          role: form.role,
          court_id: form.court_id || null,
          password: form.password,
          confidential_clearance: form.confidential_clearance,
        });
        toast.push('success', lang === 'so' ? `Akoon cusub waa la abuurtay: ${created.user.username}` : `Account created: ${created.user.username}`);
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : t('errorOccurred'));
    } finally {
      setBusy(false);
    }
  };

  const toggleStatus = async (u: UserProfile) => {
    const nextStatus = u.status === 'active' ? 'suspended' : 'active';
    if (!window.confirm(lang === 'so' ? `Ma hubtaa inaad ${nextStatus === 'suspended' ? 'joojiso' : 'hawlgasho'} akoonka ${u.username}?` : `Confirm ${nextStatus} for account ${u.username}?`)) return;
    try {
      await api.updateUser(u.id, { status: nextStatus });
      toast.push('success', lang === 'so' ? 'Xaaladda akoonka waa la beddelay.' : 'Account status updated.');
      await load();
    } catch (err) {
      toast.push('error', err instanceof Error ? err.message : t('errorOccurred'));
    }
  };

  return (
    <div>
      <PageHeader
        title={t('usersTitle')}
        subtitle={t('usersSubtitle')}
        actions={
          canCreate ? (
            <PrimaryButton onClick={openCreate}>
              <Plus className="h-4 w-4" /> {t('addUser')}
            </PrimaryButton>
          ) : undefined
        }
      />

      <AlertBox kind="warning">
        {lang === 'so'
          ? 'Fasixa qarsoon (confidential clearance) kaligiis ma furo kiisaska qarsoon ee garsoorka — kiis kasta oo qarsoon wuxuu u baahan yahay Garsoore loo xilsaaray, Guddoomiyaha, ama fasax cad oo kiis gaar ah ah. Maamulaha Nidaamka (admin.demo) si toos ah uma arko kiisaska qarsoon.'
          : 'Confidential clearance alone does not unlock sealed judicial cases — each confidential case requires the Chief Justice, the assigned Judge, or an explicit per-case grant. The System Administrator (admin.demo) does not automatically see confidential cases.'}
      </AlertBox>

      {error && (
        <div className="mt-4">
          <AlertBox kind="error">{error}</AlertBox>
        </div>
      )}

      <Card className="mt-5 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <Field label={t('search')}>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <TextInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('search')} className="pl-9" />
              </div>
            </Field>
          </div>
          <Field label={t('role')}>
            <SelectInput value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="min-w-[220px]">
              <option value="all">{t('all')}</option>
              {ALL_ROLES.map((r) => (
                <option key={r} value={r}>
                  {pick(ROLE_DEFINITIONS[r].label_so, ROLE_DEFINITIONS[r].label_en)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <PrimaryButton
            onClick={() => void load()}
            type="button"
          >
            <Search className="h-4 w-4" /> {t('filter')}
          </PrimaryButton>
        </div>
      </Card>

      {loading ? (
        <Spinner />
      ) : (
        <Card className="mt-4 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{lang === 'so' ? 'Isticmaalaha' : 'User'}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('role')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('assignedCourt')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('authorizedClearance')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('status')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('lastLogin')}</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide">{t('actions')}</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-b border-slate-100 align-top hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-navy-900">{pick(u.full_name_so, u.full_name_en)}</p>
                      <p className="font-mono text-xs text-slate-500">@{u.username} · {u.email}</p>
                      {u.id === currentUser?.id && <span className="mt-0.5 inline-block rounded bg-gold-100 px-1.5 py-0.5 text-[10px] font-bold text-gold-600">{lang === 'so' ? 'ADIGA' : 'YOU'}</span>}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-medium text-slate-800">{pick(ROLE_DEFINITIONS[u.role].label_so, ROLE_DEFINITIONS[u.role].label_en)}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{pick(u.court_name_so, u.court_name_en) ?? '—'}</td>
                    <td className="px-4 py-3">
                      {u.confidential_clearance ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                          <ShieldCheck className="h-4 w-4" /> {t('yes')}
                        </span>
                      ) : (
                        <span className="text-slate-400">{t('no')}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge value={u.status} label={enumLabel('userStatus', u.status)} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{formatDateTime(u.last_login_at)}</td>
                    <td className="px-4 py-3">
                      {canUpdate && (
                        <div className="flex justify-end gap-1.5">
                          <GhostButton onClick={() => openEdit(u)} title={t('edit')}>
                            <Pencil className="h-4 w-4" />
                          </GhostButton>
                          {u.id !== currentUser?.id && (
                            <GhostButton onClick={() => void toggleStatus(u)} title={u.status === 'active' ? t('suspendAccount') : t('activateAccount')}>
                              {u.status === 'active' ? <Ban className="h-4 w-4 text-red-600" /> : <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
                            </GhostButton>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {users.length === 0 && <p className="px-4 py-10 text-center text-sm text-slate-500">{t('noRecords')}</p>}
          </div>
        </Card>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `${t('edit')} — @${editing.username}` : t('addUser')}>
        <form onSubmit={onSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('fullNameSo')} required>
            <TextInput value={form.full_name_so} onChange={(e) => setForm({ ...form, full_name_so: e.target.value })} required />
          </Field>
          <Field label={t('fullNameEn')} required>
            <TextInput value={form.full_name_en} onChange={(e) => setForm({ ...form, full_name_en: e.target.value })} required />
          </Field>
          {!editing && (
            <>
              <Field label={t('username')} required hint="DEMO example: name.demo">
                <TextInput value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
              </Field>
              <Field label={t('initialPassword')} required hint={lang === 'so' ? 'Ugu yaraan 10 xarar, xaraf + lambar' : 'Minimum 10 characters, letters + numbers'}>
                <TextInput type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required autoComplete="new-password" />
              </Field>
            </>
          )}
          <Field label={t('email')} required>
            <TextInput type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          </Field>
          <Field label={t('assignedCourt')}>
            <SelectInput value={form.court_id} onChange={(e) => setForm({ ...form, court_id: e.target.value })}>
              <option value="">{lang === 'so' ? '— Midna (Nidaam guud) —' : '— None (system-wide) —'}</option>
              {localCourts.map((c) => (
                <option key={c.id} value={c.id}>
                  {pick(c.name_so, c.name_en)} ({c.code})
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('role')} required>
            <SelectInput
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value })}
              disabled={!!editing && !isAdminLike}
            >
              {ALL_ROLES.map((r) => (
                <option key={r} value={r}>
                  {pick(ROLE_DEFINITIONS[r].label_so, ROLE_DEFINITIONS[r].label_en)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <div className="flex items-end pb-1">
            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={form.confidential_clearance}
                disabled={!can('users:manage_clearance')}
                onChange={(e) => setForm({ ...form, confidential_clearance: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 accent-[#0B1F3A]"
              />
              {t('authorizedClearance')}
              {!can('users:manage_clearance') && <span className="text-[11px] text-slate-400">({lang === 'so' ? 'Maamul gaar ah' : 'Privileged only'})</span>}
            </label>
          </div>
          {editing && (
            <Field label={t('status')}>
              <SelectInput value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} disabled={editing.id === currentUser?.id}>
                <option value="active">{enumLabel('userStatus', 'active')}</option>
                <option value="suspended">{enumLabel('userStatus', 'suspended')}</option>
              </SelectInput>
            </Field>
          )}
          <div className="sm:col-span-2">
            <FormActions cancelLabel={t('cancel')} submitLabel={editing ? t('save') : t('create')} busy={busy} onCancel={() => setModalOpen(false)} />
          </div>
        </form>
      </Modal>
    </div>
  );
}
