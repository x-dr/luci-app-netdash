import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNetdashApi } from './useNetdashApi';
import { useNetdashStore } from '@/store/useNetdashStore';
import { calcCpu, calcDeltaRate, isValidSnapshot, mergeHistory } from '@/lib/format';
import type { ByteCounters, SnapshotResponse } from '@/types/api';

export const SNAPSHOT_QUERY_KEY = ['netdash', 'snapshot'] as const;

export function useSnapshotQuery() {
  const api = useNetdashApi();
  const activeTab = useNetdashStore((s) => s.activeTab);
  const fastPollRemaining = useNetdashStore((s) => s.fastPollRemaining);
  const decrementFastPoll = useNetdashStore((s) => s.decrementFastPoll);
  const stopFastPoll = useNetdashStore((s) => s.stopFastPoll);
  const setHistorySeries = useNetdashStore((s) => s.setHistorySeries);
  const setTotalConnectionsBadge = useNetdashStore((s) => s.setTotalConnectionsBadge);

  const hasLoadedHistoryRef = useRef(!!(api.initialSnapshot && isValidSnapshot(api.initialSnapshot)));
  const prevCpuTicksRef = useRef<number[] | undefined>(undefined);
  const prevCountersRef = useRef<ByteCounters | null>(null);
  const prevTimeRef = useRef<number | null>(null);
  const derivedRef = useRef<{ rxRate: number | null; txRate: number | null; cpuPercent: number | null }>({
    rxRate: null,
    txRate: null,
    cpuPercent: null
  });

  const initialData = isValidSnapshot(api.initialSnapshot) ? api.initialSnapshot : undefined;

  const query = useQuery<SnapshotResponse>({
    queryKey: SNAPSHOT_QUERY_KEY,
    initialData,
    queryFn: async () => {
      const wantHistory = !hasLoadedHistoryRef.current;
      const data = await api.snapshot(wantHistory);
      if (!isValidSnapshot(data)) {
        throw new Error('Invalid snapshot payload');
      }
      hasLoadedHistoryRef.current = true;
      if (useNetdashStore.getState().fastPollRemaining > 0) {
        decrementFastPoll();
      }
      return data;
    },
    enabled: activeTab === 'overview' || activeTab === 'clients',
    refetchInterval: (q) => {
      if (activeTab !== 'overview' && activeTab !== 'clients') return false;
      if (q.state.status === 'error') return 5000;
      const intervalSec = q.state.data?.settings?.interval;
      const baseMs =
        intervalSec && Number(intervalSec) >= 1 && Number(intervalSec) <= 30
          ? Number(intervalSec) * 1000
          : 3000;
      return fastPollRemaining > 0 ? 1500 : baseMs;
    },
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: 1
  });

  const snap = query.data;

  useEffect(() => {
    if (!snap || !isValidSnapshot(snap)) return;

    let rxRate: number | null = null;
    let txRate: number | null = null;
    if (snap.latest_rate && snap.latest_rate.rx != null && snap.latest_rate.tx != null) {
      rxRate = Number(snap.latest_rate.rx);
      txRate = Number(snap.latest_rate.tx);
    } else if (snap.counters && prevCountersRef.current && prevTimeRef.current != null && snap.time != null) {
      const dt = snap.time - prevTimeRef.current;
      rxRate = calcDeltaRate(snap.counters.rx, prevCountersRef.current.rx, dt);
      txRate = calcDeltaRate(snap.counters.tx, prevCountersRef.current.tx, dt);
    }
    if (snap.counters && snap.time != null) {
      prevCountersRef.current = snap.counters;
      prevTimeRef.current = snap.time;
    }

    let cpuPercent = snap.cpu_percent ?? null;
    if (cpuPercent == null && Array.isArray(snap.cpu) && prevCpuTicksRef.current) {
      cpuPercent = calcCpu(snap.cpu, prevCpuTicksRef.current);
    }
    if (Array.isArray(snap.cpu)) {
      prevCpuTicksRef.current = snap.cpu;
    }

    derivedRef.current = { rxRate, txRate, cpuPercent };

    if (!snap.public_ip_running && useNetdashStore.getState().fastPollRemaining > 0) {
      stopFastPoll();
    }

    if (snap.connections?.count != null && Number.isFinite(Number(snap.connections.count))) {
      setTotalConnectionsBadge(Number(snap.connections.count));
    }

    const nowSec = snap.time || Math.floor(Date.now() / 1000);
    const maxAge = (snap.settings?.history_minutes || 15) * 60;
    const prevSeries = useNetdashStore.getState().historySeries;
    if (snap.history && Array.isArray(snap.history.wan)) {
      setHistorySeries(mergeHistory(prevSeries, snap.history.wan, nowSec, maxAge));
    } else if (rxRate != null && txRate != null) {
      setHistorySeries(mergeHistory(prevSeries, [[nowSec, rxRate, txRate]], nowSec, maxAge));
    }
  }, [snap, setHistorySeries, setTotalConnectionsBadge, stopFastPoll]);

  const rxRate =
    snap?.latest_rate?.rx != null ? Number(snap.latest_rate.rx) : derivedRef.current.rxRate;
  const txRate =
    snap?.latest_rate?.tx != null ? Number(snap.latest_rate.tx) : derivedRef.current.txRate;
  const cpuPercent = snap?.cpu_percent != null ? snap.cpu_percent : derivedRef.current.cpuPercent;

  return {
    ...query,
    snap,
    rxRate,
    txRate,
    cpuPercent
  };
}
