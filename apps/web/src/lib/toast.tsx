import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';

type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  description?: string;
}

interface ToastApi {
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const counter = useRef(0);

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (tone: ToastTone, title: string, description?: string) => {
      const id = ++counter.current;
      setItems((prev) => [...prev.slice(-3), { id, tone, title, description }]);
      setTimeout(() => dismiss(id), tone === 'error' ? 6000 : 4200);
    },
    [dismiss],
  );

  const apiValue = useMemo<ToastApi>(
    () => ({
      success: (title, description) => push('success', title, description),
      error: (title, description) => push('error', title, description),
      info: (title, description) => push('info', title, description),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={apiValue}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-[1000] flex flex-col items-center gap-2 px-4 sm:bottom-6 sm:items-end sm:px-6">
        {items.map((item) => (
          <div
            key={item.id}
            role="status"
            className={`pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border px-4 py-3 shadow-lift animate-fade-up ${
              item.tone === 'success'
                ? 'border-forest-200 bg-forest-900 text-cream-50'
                : item.tone === 'error'
                  ? 'border-red-200 bg-white text-ink'
                  : 'border-forest-900/10 bg-white text-ink'
            }`}
          >
            <span className="mt-0.5 shrink-0">
              {item.tone === 'success' ? (
                <CircleCheck className="h-5 w-5 text-maize-300" />
              ) : item.tone === 'error' ? (
                <CircleAlert className="h-5 w-5 text-red-600" />
              ) : (
                <Info className="h-5 w-5 text-forest-600" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold leading-snug">{item.title}</p>
              {item.description ? <p className={`mt-0.5 text-[13px] leading-snug ${item.tone === 'success' ? 'text-cream-200' : 'text-ink-soft'}`}>{item.description}</p> : null}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              className={`shrink-0 rounded-full p-1 transition ${item.tone === 'success' ? 'text-cream-200 hover:bg-white/10' : 'text-ink-mute hover:bg-forest-900/5'}`}
              aria-label="Dismiss notification"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
