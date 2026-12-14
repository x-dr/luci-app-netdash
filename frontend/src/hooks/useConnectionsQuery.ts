import { useEffect } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNetdashApi } from './useNetdashApi';
import { useNetdashStore } from '@/store/useNetdashStore';
import type { ConnectionsResponse } from '@/types/api';

export function useConnectionsQuery(debouncedQ: string, isGraphHovering: boolean) {
  const api = useNetdashApi();
  const activeTab = useNetdashStore((s) => s.activeTab);
  const conn = useNetdashStore((s) => s.conn);
  const setTotalConnectionsBadge = useNetdashStore((s) => s.setTotalConnectionsBadge);

  const isActive = activeTab === 'connections';

  const query = useQuery<ConnectionsResponse>({
    queryKey: [
      'netdash',
      'connections',
      {
        ip: conn.ip,
        proto: conn.proto,
        state: conn.state,
        q: debouncedQ,
        group_by: conn.groupBy,
        scope: conn.scope,
        weight: conn.weight,
        view: conn.view
      }
    ],
    queryFn: () =>
      api.connections({
        ip: conn.ip,
        proto: conn.proto,
        state: conn.state,
        q: debouncedQ,
        limit: 500,
        group_by: conn.groupBy,
        scope: conn.scope,
        weight: conn.weight,
        view: conn.view
      }),
    enabled: isActive,
    placeholderData: keepPreviousData,
    refetchInterval: () => {
      if (!isActive || conn.paused) return false;
      if (conn.view === 'graph' && isGraphHovering) return false;
      return 3000;
    },
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: !conn.paused
  });

  useEffect(() => {
    if (query.data?.total != null && Number.isFinite(Number(query.data.total))) {
      setTotalConnectionsBadge(Number(query.data.total));
    }
  }, [query.data?.total, setTotalConnectionsBadge]);

  return query;
}
