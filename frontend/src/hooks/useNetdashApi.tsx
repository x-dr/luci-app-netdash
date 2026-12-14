import { createContext, useContext, type ReactNode, type RefObject } from 'react';
import type { NetdashApi } from '@/types/api';

export interface NetdashContextValue {
  api: NetdashApi;
  portalContainerRef: RefObject<HTMLElement | null>;
  isDark: boolean;
}

const NetdashContext = createContext<NetdashContextValue | null>(null);
const PortalContainerContext = createContext<RefObject<HTMLElement | null> | null>(null);

export function NetdashProvider({
  api,
  portalContainerRef,
  isDark,
  children
}: NetdashContextValue & { children: ReactNode }) {
  return (
    <NetdashContext.Provider value={{ api, portalContainerRef, isDark }}>
      <PortalContainerContext.Provider value={portalContainerRef}>
        {children}
      </PortalContainerContext.Provider>
    </NetdashContext.Provider>
  );
}

export function PortalContainerProvider({
  containerRef,
  children
}: {
  containerRef: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  return (
    <PortalContainerContext.Provider value={containerRef}>
      {children}
    </PortalContainerContext.Provider>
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
  const nested = useContext(PortalContainerContext);
  const ctx = useNetdashContext();
  return nested ?? ctx.portalContainerRef;
}
