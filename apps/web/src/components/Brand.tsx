import { cx } from './ui';

export function BrandMark({ className, size = 36 }: { className?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" className={className} aria-hidden="true">
      <rect width="512" height="512" rx="128" fill="#0E3B2E" />
      <circle cx="256" cy="256" r="196" fill="none" stroke="#F4B740" strokeWidth="10" strokeDasharray="4 22" strokeLinecap="round" opacity="0.75" />
      <path d="M148 160h216L196 352h172" fill="none" stroke="#FBF6EE" strokeWidth="52" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="366" cy="160" r="30" fill="#E2542C" />
      <path d="M366 142c-10 0-18 8-18 18 0 13 18 30 18 30s18-17 18-30c0-10-8-18-18-18z" fill="#FBF6EE" transform="translate(0 -3)" />
      <circle cx="366" cy="159" r="6" fill="#E2542C" />
    </svg>
  );
}

export function Brand({ light = false, size = 34, className, showTag = false }: { light?: boolean; size?: number; className?: string; showTag?: boolean }) {
  return (
    <span className={cx('inline-flex items-center gap-2.5', className)}>
      <BrandMark size={size} />
      <span className="flex flex-col leading-none">
        <span className={cx('font-display text-[17px] font-semibold tracking-tight whitespace-nowrap sm:text-[19px]', light ? 'text-cream-50' : 'text-forest-900')}>
          Zimbabwe <span className={light ? 'text-maize-300' : 'text-clay-500'}>Super App</span>
        </span>
        {showTag ? <span className={cx('mt-0.5 text-[10px] font-bold uppercase tracking-[0.14em]', light ? 'text-cream-200/80' : 'text-ink-mute')}>One Platform. Everyday Needs.</span> : null}
      </span>
    </span>
  );
}
