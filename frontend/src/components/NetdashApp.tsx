import { useRef } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NetdashProvider } from '@/hooks/useNetdashApi';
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

function NetdashShell() {
  const activeTab = useNetdashStore((s) => s.activeTab);
  const historySeries = useNetdashStore((s) => s.historySeries);
  const { snap, rxRate, txRate, cpuPercent, isError, refetch } = useSnapshotQuery();

  const hasRadios = (snap?.radios?.length ?? 0) > 0;
  const hasPorts = ((snap?.ports?.length ?? 0) + (snap?.usb_ports?.length ?? 0)) > 0;

  return (
    <div className="mx-auto flex w-full max-w-[1380px] flex-col gap-3.5 px-0.5 pt-1.5 pb-[max(1.75rem,env(safe-area-inset-bottom,0px))] @[640px]/shell:px-1">
      <Header snap={snap} />

      <main aria-label="网络仪表盘内容" className="min-w-0">
        {activeTab === 'overview' ? (
          <div role="tabpanel" aria-label="概览" className="flex flex-col gap-3.5">
            <StatusBanner snap={snap} isError={isError} onRetry={() => void refetch()} />
            <KpiCards snap={snap} rxRate={rxRate} txRate={txRate} />
            <div className="grid grid-cols-1 gap-3.5 @[880px]/shell:grid-cols-[minmax(0,1.45fr)_minmax(310px,1fr)]">
              <TrafficChartCard history={historySeries} trafficStats={snap?.traffic_stats} />
              <NetInfoCard snap={snap} />
            </div>

            {hasRadios ? (
              <>
                <div className="grid grid-cols-1 gap-3.5 @[820px]/shell:grid-cols-2">
                  <HardwareCard snap={snap} cpuPercent={cpuPercent} />
                  <WifiCard radios={snap?.radios} />
                </div>
                <PortsCard ports={snap?.ports} usbPorts={snap?.usb_ports} />
              </>
            ) : hasPorts ? (
              <div className="grid grid-cols-1 gap-3.5 @[820px]/shell:grid-cols-2">
                <HardwareCard snap={snap} cpuPercent={cpuPercent} />
                <PortsCard ports={snap?.ports} usbPorts={snap?.usb_ports} />
              </div>
            ) : (
              <HardwareCard snap={snap} cpuPercent={cpuPercent} />
            )}
          </div>
        ) : activeTab === 'clients' ? (
          <div role="tabpanel" aria-label="客户端" className="flex flex-col gap-3.5">
            <ClientsCard snap={snap} />
          </div>
        ) : (
          <div role="tabpanel" aria-label="实时连接">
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
  queryClient
}: {
  api: NetdashApi;
  isDark: boolean;
  queryClient?: QueryClient;
}) {
  const portalContainerRef = useRef<HTMLDivElement | null>(null);
  const clientRef = useRef<QueryClient | null>(null);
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

  return (
    <div
      ref={portalContainerRef}
      data-dark={isDark ? 'true' : 'false'}
      className={cn('nd-theme-root nd-app-shell @container/shell relative w-full', isDark && 'dark')}
    >
      <QueryClientProvider client={clientRef.current}>
        <NetdashProvider api={api} portalContainerRef={portalContainerRef} isDark={isDark}>
          <NetdashShell />
        </NetdashProvider>
      </QueryClientProvider>
    </div>
  );
}
