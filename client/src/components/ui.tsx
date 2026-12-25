import { useEffect, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, Lock, X } from 'lucide-react';
import { useLang } from '../lib/i18n.js';
import { useDemoMode } from '../lib/useDemoMode.js';
import type { Language } from '@rcms/shared';

/* ---------- Toast ---------- */
export interface ToastItem {
  id: number;
  kind: 'success' | 'error' | 'info';
  message: string;
}

export function Toasts({ items, dismiss }: { items: ToastItem[]; dismiss: (id: number) => void }) {
  useEffect(() => {
    if (!items.length) return;
    const timers = items.map((item) => setTimeout(() => dismiss(item.id), 6000));
    return () => timers.forEach(clearTimeout);
  }, [items, dismiss]);

  return (
    <div className="fixed bottom-4 right-4 z-[90] flex w-[min(92vw,420px)] flex-col gap-2">
      {items.map((item) => (
        <div
          key={item.id}
          className={`flex items-start gap-3 rounded-lg border px-4 py-3 shadow-lg ${
            item.kind === 'success'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
              : item.kind === 'error'
                ? 'border-red-300 bg-red-50 text-red-900'
                : 'border-navy-100 bg-navy-50 text-navy-900'
          }`}
          role="status"
        >
          {item.kind === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
          ) : item.kind === 'error' ? (
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          ) : (
            <Info className="mt-0.5 h-5 w-5 shrink-0" />
          )}
          <p className="flex-1 text-sm leading-snug">{item.message}</p>
          <button onClick={() => dismiss(item.id)} className="rounded p-0.5 hover:bg-black/5" aria-label="Dismiss">
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function useToasts() {
  return {
    push: (kind: ToastItem['kind'], message: string) => {
      const id = Date.now() + Math.random();
      window.dispatchEvent(new CustomEvent('rcms-toast', { detail: { id, kind, message } as ToastItem }));
    },
  };
}

/* ---------- Badges ---------- */
const STATUS_STYLES: Record<string, string> = {
  // cases
  registered: 'bg-sky-100 text-sky-900 border-sky-300',
  active: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  scheduled: 'bg-indigo-100 text-indigo-900 border-indigo-300',
  under_judgment: 'bg-amber-100 text-amber-900 border-amber-300',
  closed: 'bg-slate-200 text-slate-800 border-slate-300',
  appealed: 'bg-violet-100 text-violet-900 border-violet-300',
  archived: 'bg-stone-200 text-stone-800 border-stone-300',
  // confidentiality
  public_record: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  restricted: 'bg-amber-100 text-amber-900 border-amber-300',
  confidential: 'bg-red-100 text-red-900 border-red-300',
  public_archive: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  restricted_archive: 'bg-amber-100 text-amber-900 border-amber-300',
  confidential_archive: 'bg-red-100 text-red-900 border-red-300',
  // hearings
  completed: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  adjourned: 'bg-amber-100 text-amber-900 border-amber-300',
  cancelled: 'bg-red-100 text-red-900 border-red-300',
  // judgments
  draft_pending_signature: 'bg-amber-100 text-amber-900 border-amber-300',
  approved_issued: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  amended: 'bg-violet-100 text-violet-900 border-violet-300',
  sealed: 'bg-red-100 text-red-900 border-red-300',
  // appeals
  filed_pending_review: 'bg-amber-100 text-amber-900 border-amber-300',
  admitted: 'bg-sky-100 text-sky-900 border-sky-300',
  under_deliberation: 'bg-indigo-100 text-indigo-900 border-indigo-300',
  decided_upheld: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  decided_modified: 'bg-violet-100 text-violet-900 border-violet-300',
  decided_remanded: 'bg-orange-100 text-orange-900 border-orange-300',
  withdrawn: 'bg-slate-200 text-slate-800 border-slate-300',
  // referrals
  prepared: 'bg-amber-100 text-amber-900 border-amber-300',
  submitted_external: 'bg-sky-100 text-sky-900 border-sky-300',
  acknowledged_by_registry: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  remanded_external: 'bg-orange-100 text-orange-900 border-orange-300',
  closed_external: 'bg-slate-200 text-slate-800 border-slate-300',
  // misc
  SUCCESS: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  DENIED: 'bg-red-100 text-red-900 border-red-300',
  WARNING: 'bg-amber-100 text-amber-900 border-amber-300',
  ERROR: 'bg-red-100 text-red-900 border-red-300',
  suspended: 'bg-red-100 text-red-900 border-red-300',
  inactive: 'bg-slate-200 text-slate-800 border-slate-300',
  external_tracking_only: 'bg-navy-900 text-white border-navy-900',
  // workflow modules
  accepted: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  returned_for_correction: 'bg-orange-100 text-orange-900 border-orange-300',
  initial_assignment: 'bg-sky-100 text-sky-900 border-sky-300',
  reassignment: 'bg-indigo-100 text-indigo-900 border-indigo-300',
  final_judgment: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  settlement: 'bg-sky-100 text-sky-900 border-sky-300',
  withdrawal: 'bg-slate-200 text-slate-800 border-slate-300',
  transfer_out: 'bg-violet-100 text-violet-900 border-violet-300',
  other: 'bg-slate-100 text-slate-800 border-slate-300',
};

export function StatusBadge({ value, label }: { value: string; label?: string }) {
  const cls = STATUS_STYLES[value] ?? 'bg-slate-100 text-slate-800 border-slate-300';
  const isConf = value === 'confidential' || value === 'confidential_archive';
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ${cls}`}
    >
      {isConf && <Lock className="h-3 w-3" />}
      {label ?? value}
    </span>
  );
}

export function DemoTag({ lang }: { lang: Language }) {
  const demoMode = useDemoMode();
  if (!demoMode) return null;
  return (
    <span className="inline-flex items-center rounded border border-gold-500 bg-gold-100 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-gold-600">
      {lang === 'so' ? 'TUSAALE' : 'DEMO'}
    </span>
  );
}

/* ---------- Layout primitives ---------- */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="font-display text-[26px] font-bold leading-tight text-navy-900">{title}</h1>
        {subtitle && <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-600">{subtitle}</p>}
        <div className="mt-2 h-0.5 w-16 bg-gold-500" />
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-slate-200 bg-white shadow-sm ${className}`}>{children}</div>;
}

export function Spinner({ label }: { label?: string }) {
  const { t } = useLang();
  return (
    <div className="flex items-center justify-center gap-3 py-14 text-slate-600">
      <Loader2 className="h-6 w-6 animate-spin text-navy-700" />
      <span className="text-sm font-medium">{label ?? t('loading')}</span>
    </div>
  );
}

export function EmptyState({ message }: { message?: string }) {
  const { t } = useLang();
  return (
    <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-10 text-center text-sm text-slate-500">
      {message ?? t('noRecords')}
    </div>
  );
}

/* ---------- Forms ---------- */
export function Field({
  label,
  required,
  hint,
  children,
  className = '',
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
        {label} {required && <span className="text-red-600">*</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-slate-500">{hint}</span>}
    </label>
  );
}

export const inputCls =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition';

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${inputCls} ${props.className ?? ''}`} />;
}

export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`${inputCls} ${props.className ?? ''}`} rows={props.rows ?? 3} />;
}

export function SelectInput(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`${inputCls} ${props.className ?? ''}`} />;
}

export function PrimaryButton({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className="inline-flex items-center justify-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-navy-700 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {children}
    </button>
  );
}

export function GoldButton({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className="inline-flex items-center justify-center gap-2 rounded-lg bg-gold-500 px-4 py-2 text-sm font-semibold text-navy-950 shadow-sm transition hover:bg-gold-400 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {children}
    </button>
  );
}

export function GhostButton({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:border-navy-700 hover:text-navy-900 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {children}
    </button>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-navy-950/60 p-3 backdrop-blur-[2px] sm:p-6" onClick={onClose}>
      <div
        className={`my-auto w-full ${wide ? 'max-w-4xl' : 'max-w-2xl'} rounded-2xl bg-white shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-navy-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-navy-900" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="max-h-[78vh] overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
      </div>
    </div>
  );
}

export function FormActions({ cancelLabel, submitLabel, busy, onCancel }: { cancelLabel: string; submitLabel: string; busy?: boolean; onCancel: () => void }) {
  const { t } = useLang();
  return (
    <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
      <GhostButton type="button" onClick={onCancel}>
        {cancelLabel ?? t('cancel')}
      </GhostButton>
      <PrimaryButton type="submit" disabled={busy}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {submitLabel}
      </PrimaryButton>
    </div>
  );
}

export function AlertBox({ kind, children }: { kind: 'warning' | 'error' | 'info' | 'success'; children: ReactNode }) {
  const styles =
    kind === 'warning'
      ? 'border-amber-300 bg-amber-50 text-amber-900'
      : kind === 'error'
        ? 'border-red-300 bg-red-50 text-red-900'
        : kind === 'success'
          ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
          : 'border-navy-100 bg-navy-50 text-navy-900';
  const Icon = kind === 'error' ? AlertTriangle : kind === 'success' ? CheckCircle2 : Info;
  return (
    <div className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-sm leading-relaxed ${styles}`}>
      <Icon className="mt-0.5 h-5 w-5 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function BadgeCheckRow({ ok, label }: { ok: boolean; label: string }) {
  return ok ? (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
      <CheckCircle2 className="h-4 w-4" /> {label}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400">
      <X className="h-4 w-4" /> {label}
    </span>
  );
}

export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-b border-slate-100 pb-2">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-slate-900">{children}</dd>
    </div>
  );
}

/* ---------- Confirm dialog for sensitive actions ---------- */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  busy,
  destructive,
  onConfirm,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  destructive?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  const { t } = useLang();
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-slate-700">{message}</p>
        {children}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
          <GhostButton type="button" onClick={onClose}>
            {cancelLabel ?? t('cancel')}
          </GhostButton>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-white shadow-sm transition disabled:cursor-not-allowed disabled:opacity-60 ${
              destructive ? 'bg-red-700 hover:bg-red-800' : 'bg-navy-900 hover:bg-navy-700'
            }`}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ---------- Tabs ---------- */
export function Tabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: Array<{ id: T; label: string; count?: number; icon?: ReactNode }>;
  active: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-slate-200 pb-0" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          onClick={() => onChange(tab.id)}
          className={`flex shrink-0 items-center gap-2 rounded-t-lg border-b-2 px-3.5 py-2.5 text-sm font-semibold transition ${
            active === tab.id
              ? 'border-gold-500 bg-white text-navy-900'
              : 'border-transparent text-slate-500 hover:bg-slate-50 hover:text-navy-800'
          }`}
        >
          {tab.icon}
          {tab.label}
          {typeof tab.count === 'number' && (
            <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${active === tab.id ? 'bg-navy-900 text-white' : 'bg-slate-200 text-slate-700'}`}>
              {tab.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

/* ---------- Error alert with retry ---------- */
export function ErrorAlert({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useLang();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
      <span className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
        <span>{message}</span>
      </span>
      {onRetry && (
        <GhostButton type="button" onClick={onRetry} className="border-red-300 text-red-900 hover:border-red-600">
          {t('tryAgain')}
        </GhostButton>
      )}
    </div>
  );
}

/* ---------- Small info tile ---------- */
export function StatTile({ label, value, accent = 'navy' }: { label: string; value: string | number; accent?: 'navy' | 'gold' | 'emerald' | 'amber' }) {
  const styles =
    accent === 'gold'
      ? 'border-gold-300 bg-gold-100/50 text-gold-600'
      : accent === 'emerald'
        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
        : accent === 'amber'
          ? 'border-amber-200 bg-amber-50 text-amber-800'
          : 'border-navy-100 bg-navy-50 text-navy-900';
  return (
    <div className={`rounded-xl border px-4 py-3 ${styles}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wide opacity-80">{label}</p>
      <p className="mt-1 font-display text-2xl font-bold leading-none">{value}</p>
    </div>
  );
}
