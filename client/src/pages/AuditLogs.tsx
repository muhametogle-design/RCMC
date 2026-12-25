import { Fragment, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Link2, ShieldCheck } from 'lucide-react';
import type { AuditLogEntry } from '@rcms/shared';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { formatDateTime, useLang } from '../lib/i18n.js';
import {
  AlertBox,
  Card,
  Field,
  GhostButton,
  PageHeader,
  PrimaryButton,
  SelectInput,
  Spinner,
  StatusBadge,
  TextInput,
  useToasts,
  Modal,
} from '../components/ui.js';

export default function AuditLogsPage() {
  const { t, lang, enumLabel } = useLang();
  const { can } = useAuth();
  const toast = useToasts();
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState('all');
  const [actor, setActor] = useState('');
  const [action, setAction] = useState('');
  const [entityType, setEntityType] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [expanded, setExpanded] = useState<number | null>(null);
  const [selected, setSelected] = useState<AuditLogEntry | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [chainResult, setChainResult] = useState<{ valid: boolean; totalEntries: number; verifiedEntries: number; brokenAtId?: number; reason?: string } | null>(null);
  const [page, setPage] = useState(0);
  const LIMIT = 50;

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ limit: String(LIMIT), offset: String(page * LIMIT) });
      if (outcome !== 'all') qs.set('outcome', outcome);
      if (actor.trim()) qs.set('actor', actor.trim());
      if (action.trim()) qs.set('action', action.trim());
      if (entityType !== 'all') qs.set('entity_type', entityType);
      if (dateFrom) qs.set('date_from', dateFrom);
      if (dateTo) qs.set('date_to', dateTo);
      const res = await api.auditLogs(`?${qs.toString()}`);
      setLogs(res.logs);
      setTotal(res.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  const onVerify = async () => {
    setVerifyBusy(true);
    setChainResult(null);
    try {
      const res = await api.verifyAuditChain();
      setChainResult(res.verification);
      toast.push(res.verification.valid ? 'success' : 'error', res.verification.valid ? t('chainValid') : t('chainInvalid'));
    } catch (e) {
      toast.push('error', e instanceof Error ? e.message : t('errorOccurred'));
    } finally {
      setVerifyBusy(false);
    }
  };

  const entityTypes = ['all', 'user_session', 'user', 'court', 'case', 'case_document', 'hearing', 'judgment', 'appeal', 'supreme_court_referral', 'digital_archive', 'audit_log', 'system_setting', 'backup', 'report', 'permission', 'system'];

  return (
    <div>
      <PageHeader
        title={t('auditLogsTitle')}
        subtitle={t('auditLogsSubtitle')}
        actions={
          can('audit:verify_chain') ? (
            <PrimaryButton onClick={() => void onVerify()} disabled={verifyBusy}>
              <Link2 className="h-4 w-4" /> {verifyBusy ? t('loading') : t('verifyChain')}
            </PrimaryButton>
          ) : (
            <span className="text-xs text-slate-400">{lang === 'so' ? 'Xaqiijinta silsiladdu waxay u gaar tahay Maamulaha Nidaamka / Guddoomiyaha.' : 'Chain verification is restricted to System Administrator / Chief Justice.'}</span>
          )
        }
      />

      <AlertBox kind="info">
        {lang === 'so'
          ? 'Diiwaanku waa append-only: entry kasta wuxuu saxeexan yahay SHA-256 HMAC oo ku xidhan kii hore (prev_hash → entry_hash). Isbeddel kasta oo dambe wuxuu jebin doonaa xaqiijinta.'
          : 'The log is append-only: each entry is HMAC-SHA256 signed and chained to its predecessor (prev_hash → entry_hash). Any later tampering breaks verification.'}
      </AlertBox>

      {chainResult && (
        <div className="mt-4">
          <AlertBox kind={chainResult.valid ? 'success' : 'error'}>
            <span className="font-semibold">{chainResult.valid ? t('chainValid') : t('chainInvalid')}</span>
            <span className="block text-xs opacity-80">
              {chainResult.verifiedEntries}/{chainResult.totalEntries} entries verified
              {chainResult.brokenAtId ? ` · #${chainResult.brokenAtId}` : ''}
              {chainResult.reason ? ` · ${chainResult.reason}` : ''}
            </span>
          </AlertBox>
        </div>
      )}

      {error && (
        <div className="mt-4">
          <AlertBox kind="error">{error}</AlertBox>
        </div>
      )}

      <Card className="mt-5 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label={t('outcome')}>
            <SelectInput value={outcome} onChange={(e) => setOutcome(e.target.value)}>
              <option value="all">{t('all')}</option>
              {['SUCCESS', 'DENIED', 'WARNING', 'ERROR'].map((o) => (
                <option key={o} value={o}>
                  {enumLabel('outcome', o)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('actor')}>
            <TextInput value={actor} onChange={(e) => setActor(e.target.value)} placeholder="e.g. judge.demo" />
          </Field>
          <Field label={t('action')}>
            <TextInput value={action} onChange={(e) => setAction(e.target.value)} placeholder="e.g. JUDGMENT_APPROVED" />
          </Field>
          <Field label={t('entity')}>
            <SelectInput value={entityType} onChange={(e) => setEntityType(e.target.value)}>
              {entityTypes.map((s) => (
                <option key={s} value={s}>
                  {s === 'all' ? t('all') : s}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('dateFrom')}>
            <TextInput type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </Field>
          <Field label={t('dateTo')}>
            <TextInput type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </Field>
        </div>
        <div className="mt-3 flex justify-end">
          <PrimaryButton
            type="button"
            onClick={() => {
              setPage(0);
              void load();
            }}
          >
            {t('filter')}
          </PrimaryButton>
        </div>
      </Card>

      {loading ? (
        <Spinner />
      ) : (
        <Card className="mt-4 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th className="w-10 px-3 py-3" />
                  <th className="px-3 py-3 text-xs font-semibold uppercase tracking-wide">#{lang === 'so' ? 'Tirada' : 'ID'}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('timestamp')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('actor')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('action')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('entity')}</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">{t('outcome')}</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <Fragment key={log.id}>
                    <tr className="cursor-pointer border-b border-slate-100 hover:bg-slate-50" onClick={() => setExpanded(expanded === log.id ? null : log.id)}>
                      <td className="px-3 py-3 text-slate-400">{expanded === log.id ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-xs text-slate-400">{log.id}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">{formatDateTime(log.occurred_at)}</td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="font-medium text-navy-900">{log.actor_username}</span>
                        <span className="block text-[11px] uppercase tracking-wide text-slate-400">{log.actor_role}</span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800">{log.action}</td>
                      <td className="max-w-[200px] px-4 py-3 text-xs text-slate-600">
                        <span className="font-medium">{log.entity_type}</span>
                        {log.entity_id && <span className="block truncate font-mono text-[11px] text-slate-400" title={log.entity_id}>{log.entity_id}</span>}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge value={log.outcome} label={enumLabel('outcome', log.outcome)} />
                      </td>
                    </tr>
                    {expanded === log.id && (
                      <tr className="border-b border-slate-200 bg-navy-50/70">
                        <td colSpan={7} className="px-6 py-4">
                          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                            <div>
                              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t('details')}</p>
                              <pre className="mt-1 max-h-44 overflow-auto rounded-lg bg-white p-3 font-mono text-[11px] leading-relaxed text-slate-700 ring-1 ring-slate-200">
                                {JSON.stringify(log.details_json, null, 2)}
                              </pre>
                            </div>
                            <div className="space-y-2 text-xs">
                              <p>
                                <span className="font-semibold text-slate-500">prev_hash: </span>
                                <span className="break-all font-mono text-slate-700">{log.prev_hash}</span>
                              </p>
                              <p>
                                <span className="font-semibold text-slate-500">entry_hash: </span>
                                <span className="break-all font-mono text-slate-700">{log.entry_hash}</span>
                              </p>
                              <p className="text-slate-400">
                                IP: {log.ip_address ?? '—'} · {log.user_agent?.slice(0, 80) ?? ''}
                              </p>
                              <GhostButton type="button" onClick={(e) => { e.stopPropagation(); setSelected(log); }}>
                                {t('viewDetails')}
                              </GhostButton>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
            {logs.length === 0 && <p className="px-4 py-10 text-center text-sm text-slate-500">{t('noRecords')}</p>}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3 text-sm text-slate-600">
            <span>
              {total} {lang === 'so' ? 'entry' : 'entries'} · {lang === 'so' ? 'Bogga' : 'Page'} {page + 1}
            </span>
            <div className="flex gap-2">
              <GhostButton type="button" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
                ← {lang === 'so' ? 'Hore' : 'Previous'}
              </GhostButton>
              <GhostButton type="button" disabled={(page + 1) * LIMIT >= total} onClick={() => setPage((p) => p + 1)}>
                {lang === 'so' ? 'Xiga' : 'Next'} →
              </GhostButton>
            </div>
          </div>
        </Card>
      )}

      <Modal open={!!selected} onClose={() => setSelected(null)} title={`${selected?.action ?? ''} (#${selected?.id ?? ''})`} wide>
        {selected && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge value={selected.outcome} label={enumLabel('outcome', selected.outcome)} />
              <span className="text-sm text-slate-500">
                {selected.actor_username} ({selected.actor_role}) · {formatDateTime(selected.occurred_at)}
              </span>
            </div>
            <pre className="max-h-[50vh] overflow-auto rounded-lg bg-navy-950 p-4 font-mono text-xs leading-relaxed text-emerald-100">
              {JSON.stringify({ id: selected.id, action: selected.action, entity_type: selected.entity_type, entity_id: selected.entity_id, details: selected.details_json, prev_hash: selected.prev_hash, entry_hash: selected.entry_hash }, null, 2)}
            </pre>
            <p className="flex items-center gap-2 text-xs text-slate-400">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              {lang === 'so' ? 'Entry-kan lama beddeli karo: hash-kiisu wuxuu ku xidhan yahay kii hore, isbeddel kastaana waa la ogaan doonaa.' : 'This entry is tamper-evident: its hash chains to the previous entry, so any alteration is detectable.'}
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}
