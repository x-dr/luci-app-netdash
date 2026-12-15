import { useCallback, useEffect, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NetdashProvider, useNetdashApi } from '@/hooks/useNetdashApi';
import { useSnapshotQuery } from '@/hooks/useSnapshotQuery';
import { useNetdashStore } from '@/store/useNetdashStore';
import { Header } from '@/components/Header';
import { StatusBanner } from '@/components/StatusBanner';
import { KpiCards } from '@/components/KpiCards';
import { TrafficChartCard } from '@/components/TrafficChartCard';
import { NetInfoCard } from '@/components/NetInfoCard';
import { ClientsCard } from '@/components/ClientsCard';
import { HardwareCard } from '@/components/HardwareCard';
import { WifiCard } from '@/components/WifiCard';
import { PortsCard } from '@/components/PortsCard';
import { ConnectionsPanel } from '@/components/ConnectionsPanel';
import { ClientDrawer } from '@/components/ClientDrawer';
import { SettingsModal } from '@/components/SettingsModal';
import { RebootDialog } from '@/components/RebootDialog';
import { ToastViewport } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import type { NetdashApi } from '@/types/api';

function NetdashShell({
  stickyTop,
  onHeaderHeightChange
}: {
  stickyTop: number;
  onHeaderHeightChange: (heightPx: number) => void;
}) {
  const api = useNetdashApi();
  const activeTab = useNetdashStore((s) => s.activeTab);
  const historySeries = useNetdashStore((s) => s.historySeries);
  const { snap, rxRate, txRate, cpuPercent, isError, refetch } = useSnapshotQuery();

  const radioCount = snap?.radios?.length ?? 0;
  const totalPorts = (snap?.ports?.length ?? 0) + (snap?.usb_ports?.length ?? 0);
  const hasRadios = radioCount > 0;
  const hasPorts = totalPorts > 0;
  // Pair Wifi + Ports stacked beside Hardware when counts fit compactly,
  // eliminating the half-empty WifiCard void and half-empty PortsCard row.
  const useCompactBento = hasRadios && hasPorts && radioCount <= 3 && totalPorts <= 6;

  return (
    <div className="nd-shell-flow mx-auto flex w-full max-w-[1440px] flex-col gap-3.5 px-0.5 pt-1 pb-[max(1.75rem,env(safe-area-inset-bottom,0px))] @[640px]/shell:px-1">
      <Header snap={snap} stickyTop={stickyTop} onHeightChange={onHeaderHeightChange} />

      <main id="nd-main-content" tabIndex={-1} aria-label="网络仪表盘内容" className="min-w-0 outline-none">
        {activeTab === 'overview' ? (
          <div
            role="tabpanel"
            id="nd-panel-overview"
            aria-labelledby="nd-tab-overview"
            className="flex flex-col gap-3.5"
          >
            <StatusBanner snap={snap} isError={isError} onRetry={() => void refetch()} />
            <KpiCards snap={snap} rxRate={rxRate} txRate={txRate} />
            <div className="grid grid-cols-1 gap-3.5 @[880px]/shell:grid-cols-[minmax(0,1.48fr)_minmax(310px,1fr)]">
              <TrafficChartCard history={historySeries} trafficStats={snap?.traffic_stats} />
              <NetInfoCard snap={snap} />
            </div>

            {useCompactBento ? (
              <div className="grid grid-cols-1 gap-3.5 @[840px]/shell:grid-cols-[minmax(0,1.06fr)_minmax(0,1fr)] @[840px]/shell:items-stretch">
                <HardwareCard snap={snap} cpuPercent={cpuPercent} />
                <div className="flex flex-col gap-3.5">
                  <WifiCard radios={snap?.radios} manageUrl={api.urls?.wireless} className="h-auto" />
                  <PortsCard
                    ports={snap?.ports}
                    usbPorts={snap?.usb_ports}
                    compact
                    className="flex-1"
                  />
                </div>
              </div>
            ) : hasRadios && hasPorts ? (
              <>
                <div className="grid grid-cols-1 gap-3.5 @[820px]/shell:grid-cols-2">
                  <HardwareCard snap={snap} cpuPercent={cpuPercent} />
                  <WifiCard radios={snap?.radios} manageUrl={api.urls?.wireless} />
                </div>
                <PortsCard ports={snap?.ports} usbPorts={snap?.usb_ports} />
              </>
            ) : hasRadios ? (
              <div className="grid grid-cols-1 gap-3.5 @[820px]/shell:grid-cols-2">
                <HardwareCard snap={snap} cpuPercent={cpuPercent} />
                <WifiCard radios={snap?.radios} manageUrl={api.urls?.wireless} />
              </div>
            ) : hasPorts ? (
              <div className="grid grid-cols-1 gap-3.5 @[820px]/shell:grid-cols-2">
                <HardwareCard snap={snap} cpuPercent={cpuPercent} />
                <PortsCard ports={snap?.ports} usbPorts={snap?.usb_ports} compact />
              </div>
            ) : (
              <HardwareCard snap={snap} cpuPercent={cpuPercent} />
            )}
          </div>
        ) : activeTab === 'clients' ? (
          <div
            role="tabpanel"
            id="nd-panel-clients"
            aria-labelledby="nd-tab-clients"
            className="flex flex-col gap-3.5"
          >
            <ClientsCard snap={snap} />
          </div>
        ) : (
          <div
            role="tabpanel"
            id="nd-panel-connections"
            aria-labelledby="nd-tab-connections"
          >
            <ConnectionsPanel />
          </div>
        )}
      </main>

      <ClientDrawer snap={snap} />
      <SettingsModal snap={snap} />
      <RebootDialog />
      <ToastViewport />
    </div>
  );
}

export function NetdashApp({
  api,
  isDark,
  stickyTop = 0,
  queryClient
}: {
  api: NetdashApi;
  isDark: boolean;
  stickyTop?: number;
  queryClient?: QueryClient;
}) {
  const portalContainerRef = useRef<HTMLDivElement | null>(null);
  const clientRef = useRef<QueryClient | null>(null);
  const [headerHeight, setHeaderHeight] = useState(58);

  if (!clientRef.current) {
    clientRef.current =
      queryClient ||
      new QueryClient({
        defaultOptions: {
          queries: {
            refetchOnReconnect: true,
            retry: 1
          }
        }
      });
  }

  const handleHeaderHeightChange = useCallback((h: number) => {
    setHeaderHeight((prev) => (Math.abs(prev - h) >= 2 ? h : prev));
  }, []);

  // Keep host document scroll-padding-top synced so keyboard focus is never obscured
  // by LuCI's fixed navbar + NetDash's sticky header (WCAG 2.4.11 Focus Not Obscured).
  useEffect(() => {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const html = document.documentElement;
    const prev = html.style.scrollPaddingTop;
    html.style.scrollPaddingTop = `${Math.max(0, Math.round(stickyTop + headerHeight + 16))}px`;
    return () => {
      html.style.scrollPaddingTop = prev;
    };
  }, [stickyTop, headerHeight]);

  return (
    <div
      ref={portalContainerRef}
      data-dark={isDark ? 'true' : 'false'}
      style={
        {
          '--nd-sticky-top': `${Math.max(0, Math.round(stickyTop))}px`,
          '--nd-header-height': `${Math.max(44, Math.round(headerHeight))}px`
        } as React.CSSProperties
      }
      className={cn('nd-theme-root nd-app-shell @container/shell relative w-full', isDark && 'dark')}
    >
      <QueryClientProvider client={clientRef.current}>
        <NetdashProvider api={api} portalContainerRef={portalContainerRef} isDark={isDark}>
          <NetdashShell stickyTop={stickyTop} onHeaderHeightChange={handleHeaderHeightChange} />
        </NetdashProvider>
      </QueryClientProvider>
    </div>
  );
}
