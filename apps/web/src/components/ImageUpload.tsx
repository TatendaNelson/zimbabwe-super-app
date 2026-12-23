import { useRef, useState } from 'react';
import { ExternalLink, FileText, ImagePlus, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { errorMessage, openPrivateFile, uploadFile } from '../lib/api';
import { Button, cx } from './ui';

interface ImageUploadProps {
  value: string | null;
  onChange: (url: string | null) => void;
  label?: string;
  hint?: string;
  isPrivate?: boolean;
  kind?: string;
  aspect?: 'square' | 'wide' | 'banner';
  className?: string;
  allowPdf?: boolean;
  compact?: boolean;
}

/** Uploads an image (or private PDF document) to the API and reports back its stored URL. */
export function ImageUpload({ value, onChange, label, hint, isPrivate = false, kind, aspect = 'wide', className, allowPdf = false, compact = false }: ImageUploadProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const aspectClass = aspect === 'square' ? 'aspect-square' : aspect === 'banner' ? 'aspect-[16/6]' : 'aspect-[16/9]';

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const uploaded = await uploadFile(file, { private: isPrivate, kind });
      onChange(uploaded.url);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div className={className}>
      {label ? (
        <p className="label-base">
          {label}
          {hint ? <span className="ml-1.5 text-[11.5px] font-normal text-ink-mute">{hint}</span> : null}
        </p>
      ) : null}
      <input
        ref={inputRef}
        type="file"
        accept={allowPdf ? 'image/jpeg,image/png,image/webp,application/pdf' : 'image/jpeg,image/png,image/webp'}
        className="hidden"
        onChange={(e) => void handleFile(e.target.files?.[0])}
      />

      {value ? (
        isPrivate ? (
          <div className={cx('flex items-center justify-between gap-3 rounded-2xl border border-forest-200 bg-forest-50 px-4 py-3', className)}>
            <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-forest-900">
              <FileText className="h-5 w-5 shrink-0" />
              <span className="truncate">Document uploaded</span>
            </span>
            <span className="flex shrink-0 gap-1">
              <Button variant="ghost" size="sm" icon={ExternalLink} onClick={() => void openPrivateFile(value).catch((e) => setError(errorMessage(e)))}>
                View
              </Button>
              <Button variant="ghost" size="sm" icon={RefreshCw} onClick={() => inputRef.current?.click()} loading={busy}>
                Replace
              </Button>
              <Button variant="ghost" size="sm" icon={Trash2} onClick={() => onChange(null)} aria-label="Remove document" />
            </span>
          </div>
        ) : (
          <div className={cx('group relative overflow-hidden rounded-2xl border border-forest-900/10 bg-cream-200', aspectClass, compact && 'max-w-[180px]')}>
            <img src={value} alt="Upload preview" className="h-full w-full object-cover" />
            <div className="absolute inset-0 flex items-end justify-end gap-1.5 bg-gradient-to-t from-forest-950/60 via-transparent to-transparent p-2 opacity-100 sm:opacity-0 sm:transition sm:group-hover:opacity-100">
              <button type="button" onClick={() => inputRef.current?.click()} className="rounded-full bg-white/95 px-3 py-1.5 text-xs font-bold text-forest-900 shadow hover:bg-white">
                {busy ? 'Uploading…' : 'Change'}
              </button>
              <button type="button" onClick={() => onChange(null)} className="rounded-full bg-white/95 p-1.5 text-red-600 shadow hover:bg-white" aria-label="Remove image">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        )
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className={cx(
            'flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-forest-900/15 bg-white/70 text-center transition hover:border-forest-700/50 hover:bg-forest-50/60 disabled:opacity-60',
            compact ? 'h-28 px-3' : cx(aspectClass, 'px-4'),
          )}
        >
          {busy ? <Loader2 className="h-6 w-6 animate-spin text-forest-700" /> : isPrivate ? <FileText className="h-6 w-6 text-forest-700" /> : <ImagePlus className="h-6 w-6 text-forest-700" />}
          <span className="text-[13px] font-bold text-forest-900">{busy ? 'Uploading…' : isPrivate ? 'Upload document' : 'Add a photo'}</span>
          {!compact ? <span className="text-[11.5px] text-ink-mute">{allowPdf ? 'JPG, PNG, WebP or PDF · up to 5 MB' : 'JPG, PNG or WebP · up to 5 MB'}</span> : null}
        </button>
      )}
      {error ? <p className="mt-1.5 text-[12.5px] font-medium text-red-600">{error}</p> : null}
    </div>
  );
}
