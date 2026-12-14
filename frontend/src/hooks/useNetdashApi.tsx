import { createContext, useContext, type ReactNode, type RefObject } from 'react';
import type { NetdashApi } from '@/types/api';

export interface NetdashContextValue {
  api: NetdashApi;
  portalContainerRef: RefObject<HTMLElement | null>;
  isDark: boolean;
}

const NetdashContext = createContext<NetdashContextValue | null>(null);

export function NetdashProvider({
  api,
  portalContainerRef,
  isDark,
  children
}: NetdashContextValue & { children: ReactNode }) {
  return (
    <NetdashContext.Provider value={{ api, portalContainerRef, isDark }}>
      {children}
    </NetdashContext.Provider>
  );
}

export function useNetdashContext(): NetdashContextValue {
  const ctx = useContext(NetdashContext);
  if (!ctx) {
    throw new Error('useNetdashContext must be used inside NetdashProvider');
  }
  return ctx;
}

export function useNetdashApi(): NetdashApi {
  return useNetdashContext().api;
}

export function usePortalContainer(): RefObject<HTMLElement | null> {
  return useNetdashContext().portalContainerRef;
}
