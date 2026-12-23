import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { get } from './api';
import type { AppConfigInfo, City, PaymentMethodInfo } from './types';

interface AppConfigContextValue {
  config: AppConfigInfo | null;
  methods: PaymentMethodInfo[];
  cities: City[];
  loading: boolean;
}

const AppConfigContext = createContext<AppConfigContextValue>({ config: null, methods: [], cities: [], loading: true });

export function AppConfigProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<AppConfigInfo | null>(null);
  const [methods, setMethods] = useState<PaymentMethodInfo[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [cfg, pm, ct] = await Promise.all([
          get<AppConfigInfo>('/config', { auth: false }),
          get<{ methods: PaymentMethodInfo[] }>('/payments/methods', { auth: false }),
          get<{ cities: City[] }>('/cities', { auth: false }),
        ]);
        if (!active) return;
        setConfig(cfg);
        setMethods(pm.methods);
        setCities(ct.cities);
      } catch {
        // The app still renders; screens that need config show their own error states.
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const value = useMemo(() => ({ config, methods, cities, loading }), [config, methods, cities, loading]);
  return <AppConfigContext.Provider value={value}>{children}</AppConfigContext.Provider>;
}

export function useAppConfig(): AppConfigContextValue {
  return useContext(AppConfigContext);
}
