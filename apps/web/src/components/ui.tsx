import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Check, CircleAlert, Copy, Inbox, Loader2, Star, X, type LucideIcon } from 'lucide-react';
import { useEscape } from '../lib/hooks';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/* ------------------------------- Button ------------------------------- */

type ButtonVariant = 'primary' | 'dark' | 'secondary' | 'ghost' | 'danger' | 'maize' | 'soft';
type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-clay-500 text-white hover:bg-clay-600 active:bg-clay-700 shadow-glow disabled:shadow-none',
  dark: 'bg-forest-800 text-cream-50 hover:bg-forest-900 active:bg-forest-950 shadow-soft',
  secondary: 'bg-white text-forest-900 border border-forest-900/15 hover:border-forest-900/35 hover:bg-cream-50',
  ghost: 'bg-transparent text-forest-900 hover:bg-forest-900/[0.06]',
  danger: 'bg-red-600 text-white hover:bg-red-700',
  maize: 'bg-maize-400 text-forest-950 hover:bg-maize-300',
  soft: 'bg-forest-50 text-forest-800 hover:bg-forest-100',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'h-9 px-3.5 text-[13px] gap-1.5 rounded-xl',
  md: 'h-11 px-5 text-sm gap-2 rounded-2xl',
  lg: 'h-13 px-6 text-[15px] gap-2 rounded-2xl py-3.5',
  icon: 'h-10 w-10 rounded-full justify-center',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  full?: boolean;
  icon?: LucideIcon;
  iconRight?: LucideIcon;
}

export function Button({ variant = 'primary', size = 'md', loading, full, icon: Icon, iconRight: IconRight, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cx(
        'inline-flex select-none items-center justify-center whitespace-nowrap font-bold transition-all duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-55 disabled:active:scale-100',
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        full && 'w-full',
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : Icon ? <Icon className={size === 'sm' ? 'h-4 w-4' : 'h-[18px] w-[18px]'} /> : null}
      {children}
      {IconRight && !loading ? <IconRight className={size === 'sm' ? 'h-4 w-4' : 'h-[18px] w-[18px]'} /> : null}
    </button>
  );
}

/* ------------------------------- Form fields ------------------------------- */

interface FieldWrapProps {
  label?: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
  children: ReactNode;
  className?: string;
  htmlFor?: string;
}

export function Field({ label, hint, error, required, children, className, htmlFor }: FieldWrapProps) {
  return (
    <div className={className}>
      {label ? (
        <label htmlFor={htmlFor} className="label-base">
          {label}
          {required ? <span className="ml-0.5 text-clay-500">*</span> : null}
        </label>
      ) : null}
      {children}
      {error ? (
        <p className="mt-1.5 flex items-start gap-1 text-[12.5px] font-medium text-red-600">
          <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-[12.5px] leading-snug text-ink-mute">{hint}</p>
      ) : null}
    </div>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string | null;
  prefix?: string;
  suffix?: ReactNode;
}

export function Input({ label, hint, error, prefix, suffix, className, id, required, ...rest }: InputProps) {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <Field label={label} hint={hint} error={error} required={required} htmlFor={inputId} className={className}>
      <div className="relative">
        {prefix ? <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-sm font-semibold text-ink-mute">{prefix}</span> : null}
        <input
          id={inputId}
          required={required}
          aria-invalid={error ? true : undefined}
          className={cx('input-base', prefix ? 'pl-9' : null, suffix ? 'pr-11' : null, error && 'border-red-400 focus:border-red-500 focus:ring-red-500/10')}
          {...rest}
        />
        {suffix ? <span className="absolute inset-y-0 right-3 flex items-center">{suffix}</span> : null}
      </div>
    </Field>
  );
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string | null;
}

export function Textarea({ label, hint, error, className, id, required, rows = 3, ...rest }: TextareaProps) {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <Field label={label} hint={hint} error={error} required={required} htmlFor={inputId} className={className}>
      <textarea id={inputId} rows={rows} required={required} className={cx('input-base resize-y leading-relaxed', error && 'border-red-400')} {...rest} />
    </Field>
  );
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  hint?: string;
  error?: string | null;
}

export function Select({ label, hint, error, className, id, required, children, ...rest }: SelectProps) {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <Field label={label} hint={hint} error={error} required={required} htmlFor={inputId} className={className}>
      <select id={inputId} required={required} className={cx('input-base appearance-none bg-[length:16px] bg-[right_1rem_center] bg-no-repeat pr-10', error && 'border-red-400')} style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%230E3B2E' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }} {...rest}>
        {children}
      </select>
    </Field>
  );
}

export function Toggle({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (next: boolean) => void; label?: string; description?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)} className={cx('flex items-center gap-3 text-left disabled:opacity-50', label ? '' : '')}>
      <span className={cx('relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors', checked ? 'bg-forest-700' : 'bg-forest-900/15')}>
        <span className={cx('inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform', checked ? 'translate-x-6' : 'translate-x-1')} />
      </span>
      {label ? (
        <span className="min-w-0">
          <span className="block text-sm font-bold text-forest-900">{label}</span>
          {description ? <span className="mt-0.5 block text-xs leading-snug text-ink-mute">{description}</span> : null}
        </span>
      ) : null}
    </button>
  );
}

/* ------------------------------- Badge ------------------------------- */

export function Badge({ tone = 'gray', children, className, dot }: { tone?: string; children: ReactNode; className?: string; dot?: boolean }) {
  const tones: Record<string, string> = {
    amber: 'bg-maize-100 text-maize-800 border-maize-300/60',
    blue: 'bg-sky-50 text-sky-800 border-sky-200',
    violet: 'bg-violet-50 text-violet-800 border-violet-200',
    clay: 'bg-clay-50 text-clay-700 border-clay-200',
    green: 'bg-forest-50 text-forest-800 border-forest-200',
    red: 'bg-red-50 text-red-700 border-red-200',
    gray: 'bg-stone-100 text-stone-600 border-stone-200',
    dark: 'bg-forest-800 text-cream-50 border-forest-800',
    maize: 'bg-maize-400 text-forest-950 border-maize-400',
  };
  const dots: Record<string, string> = {
    amber: 'bg-maize-500',
    blue: 'bg-sky-500',
    violet: 'bg-violet-500',
    clay: 'bg-clay-500',
    green: 'bg-forest-500',
    red: 'bg-red-500',
    gray: 'bg-stone-400',
    dark: 'bg-maize-400',
    maize: 'bg-forest-900',
  };
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11.5px] font-bold leading-5', tones[tone] || tones.gray, className)}>
      {dot ? <span className={cx('h-1.5 w-1.5 rounded-full', dots[tone] || dots.gray)} /> : null}
      {children}
    </span>
  );
}

/* ------------------------------- Feedback ------------------------------- */

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('h-5 w-5 animate-spin text-forest-700', className)} />;
}

export function PageLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-ink-mute">
      <Spinner className="h-7 w-7" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, description, action, className }: { icon?: LucideIcon; title: string; description?: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cx('flex flex-col items-center justify-center rounded-3xl border border-dashed border-forest-900/15 bg-white/60 px-6 py-12 text-center', className)}>
      <span className="mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-forest-50 text-forest-700">
        <Icon className="h-7 w-7" />
      </span>
      <h3 className="text-lg font-semibold text-forest-900">{title}</h3>
      {description ? <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-ink-mute">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ message, onRetry, className }: { message: string; onRetry?: () => void; className?: string }) {
  return (
    <div className={cx('flex flex-col items-center justify-center rounded-3xl border border-red-200 bg-red-50/60 px-6 py-10 text-center', className)}>
      <CircleAlert className="mb-2 h-8 w-8 text-red-500" />
      <p className="max-w-md text-sm font-semibold text-red-800">{message}</p>
      {onRetry ? (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('skeleton', className)} />;
}

/* ------------------------------- Modal ------------------------------- */

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  hideClose,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  hideClose?: boolean;
}) {
  useEscape(onClose, open);
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;
  const widths = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' };
  return (
    <div className="fixed inset-0 z-[900] flex items-end justify-center p-0 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : 'Dialog'}>
      <div className="absolute inset-0 bg-forest-950/50 backdrop-blur-[3px] animate-fade-in" onClick={onClose} />
      <div className={cx('relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-4xl bg-cream-50 shadow-lift animate-slide-up sm:rounded-4xl sm:animate-fade-up', widths[size])}>
        {title || !hideClose ? (
          <div className="flex items-start justify-between gap-4 border-b border-forest-900/[0.07] px-5 py-4 sm:px-6">
            <div className="min-w-0">
              {title ? <h3 className="text-lg font-semibold leading-tight text-forest-900 sm:text-xl">{title}</h3> : null}
              {description ? <p className="mt-1 text-[13px] leading-snug text-ink-mute">{description}</p> : null}
            </div>
            {!hideClose ? (
              <button type="button" onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-mute transition hover:bg-forest-900/[0.06] hover:text-forest-900" aria-label="Close">
                <X className="h-5 w-5" />
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
        {footer ? <div className="flex flex-col-reverse gap-2 border-t border-forest-900/[0.07] bg-white/60 px-5 py-4 sm:flex-row sm:justify-end sm:px-6">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Drawer({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  useEscape(onClose, open);
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[900]" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-forest-950/50 backdrop-blur-[3px] animate-fade-in" onClick={onClose} />
      <aside className="absolute inset-x-0 bottom-0 flex max-h-[88vh] flex-col rounded-t-4xl bg-cream-50 shadow-lift animate-slide-up sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:w-[420px] sm:rounded-none sm:rounded-l-4xl sm:animate-fade-in">
        <div className="flex items-center justify-between border-b border-forest-900/[0.07] px-5 py-4">
          <h3 className="text-lg font-semibold text-forest-900">{title}</h3>
          <button type="button" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full text-ink-mute transition hover:bg-forest-900/[0.06]" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <div className="border-t border-forest-900/[0.07] bg-white/70 px-5 py-4 pb-safe">{footer}</div> : null}
      </aside>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  loading,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean;
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ButtonVariant;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  return (
    <Modal
      open={open}
      onClose={loading ? () => undefined : onCancel}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={tone} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {message ? <p className="text-sm leading-relaxed text-ink-soft">{message}</p> : null}
      {children}
    </Modal>
  );
}

/* ------------------------------- Data display ------------------------------- */

export function StatCard({ label, value, hint, icon: Icon, tone = 'forest', className }: { label: string; value: ReactNode; hint?: ReactNode; icon?: LucideIcon; tone?: 'forest' | 'clay' | 'maize' | 'white'; className?: string }) {
  const tones = {
    forest: 'bg-forest-800 text-cream-50 border-forest-800',
    clay: 'bg-clay-500 text-white border-clay-500',
    maize: 'bg-maize-400 text-forest-950 border-maize-400',
    white: 'bg-white text-forest-900 border-forest-900/[0.07]',
  };
  const iconTones = {
    forest: 'bg-white/10 text-maize-300',
    clay: 'bg-white/15 text-white',
    maize: 'bg-forest-950/10 text-forest-900',
    white: 'bg-forest-50 text-forest-700',
  };
  return (
    <div className={cx('rounded-3xl border p-4 shadow-soft sm:p-5', tones[tone], className)}>
      <div className="flex items-start justify-between gap-2">
        <p className={cx('text-[12px] font-bold uppercase tracking-wider', tone === 'white' ? 'text-ink-mute' : 'opacity-75')}>{label}</p>
        {Icon ? (
          <span className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-xl', iconTones[tone])}>
            <Icon className="h-[18px] w-[18px]" />
          </span>
        ) : null}
      </div>
      <p className="mt-2 font-display text-2xl font-semibold leading-none sm:text-[28px]">{value}</p>
      {hint ? <p className={cx('mt-2 text-[12.5px] leading-snug', tone === 'white' ? 'text-ink-mute' : 'opacity-75')}>{hint}</p> : null}
    </div>
  );
}

export function Stars({ rating, size = 'sm', showValue = false, count }: { rating: number; size?: 'sm' | 'md'; showValue?: boolean; count?: number }) {
  const px = size === 'sm' ? 'h-3.5 w-3.5' : 'h-5 w-5';
  return (
    <span className="inline-flex items-center gap-1">
      <span className="inline-flex items-center">
        {[1, 2, 3, 4, 5].map((n) => (
          <Star key={n} className={cx(px, n <= Math.round(rating) ? 'fill-maize-400 text-maize-400' : 'fill-transparent text-forest-900/20')} />
        ))}
      </span>
      {showValue ? <span className="text-[13px] font-bold text-forest-900">{rating > 0 ? rating.toFixed(1) : 'New'}</span> : null}
      {count !== undefined ? <span className="text-xs text-ink-mute">({count})</span> : null}
    </span>
  );
}

export function StarInput({ value, onChange, label }: { value: number; onChange: (v: number) => void; label?: string }) {
  return (
    <div>
      {label ? <p className="label-base">{label}</p> : null}
      <div className="flex items-center gap-1" role="radiogroup" aria-label={label || 'Rating'}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} star${n === 1 ? '' : 's'}`} onClick={() => onChange(n)} className="rounded-lg p-1 transition hover:scale-110">
            <Star className={cx('h-8 w-8 transition', n <= value ? 'fill-maize-400 text-maize-400' : 'fill-transparent text-forest-900/20 hover:text-maize-400')} />
          </button>
        ))}
        <span className="ml-2 text-sm font-semibold text-ink-soft">{['', 'Poor', 'Fair', 'Good', 'Great', 'Excellent'][value] || ''}</span>
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange, className }: { tabs: Array<{ value: T; label: string; count?: number }>; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={cx('no-scrollbar flex gap-1.5 overflow-x-auto rounded-2xl bg-forest-900/[0.05] p-1', className)}>
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          onClick={() => onChange(tab.value)}
          className={cx(
            'inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-bold transition',
            value === tab.value ? 'bg-white text-forest-900 shadow-sm' : 'text-ink-soft hover:bg-white/50 hover:text-forest-900',
          )}
        >
          {tab.label}
          {tab.count !== undefined ? (
            <span className={cx('rounded-full px-1.5 py-0.5 text-[10.5px] font-extrabold leading-none', value === tab.value ? 'bg-clay-500 text-white' : 'bg-forest-900/10 text-forest-900')}>{tab.count}</span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          // Clipboard not available; ignore.
        }
      }}
      className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-bold text-forest-700 transition hover:bg-forest-50"
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? 'Copied' : label}
    </button>
  );
}

/** Simple inline alert banner. */
export function Alert({ tone = 'info', title, children, className }: { tone?: 'info' | 'success' | 'warning' | 'error'; title?: string; children?: ReactNode; className?: string }) {
  const tones = {
    info: 'border-sky-200 bg-sky-50 text-sky-900',
    success: 'border-forest-200 bg-forest-50 text-forest-900',
    warning: 'border-maize-300 bg-maize-50 text-maize-900',
    error: 'border-red-200 bg-red-50 text-red-900',
  };
  return (
    <div className={cx('rounded-2xl border px-4 py-3 text-[13px] leading-relaxed', tones[tone], className)}>
      {title ? <p className="font-bold">{title}</p> : null}
      {children ? <div className={title ? 'mt-0.5 opacity-90' : ''}>{children}</div> : null}
    </div>
  );
}

/** Inline loading overlay for sections. */
export function LoadingBlock({ lines = 3 }: { lines?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} className={cx('h-5', i === 0 ? 'w-1/3' : i === lines - 1 ? 'w-2/3' : 'w-full')} />
      ))}
    </div>
  );
}

export function useClickOutside<T extends HTMLElement>(onOutside: () => void) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onOutside();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onOutside]);
  return ref;
}
