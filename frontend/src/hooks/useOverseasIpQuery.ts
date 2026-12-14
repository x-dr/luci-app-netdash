import { useQuery } from '@tanstack/react-query';
import { useNetdashApi } from '@/hooks/useNetdashApi';
import { DEFAULT_OVERSEAS_URL, fetchOverseasIp, type OverseasFetchResult } from '@/lib/format';

export function useOverseasIpQuery(enabled: boolean, url?: string) {
  const api = useNetdashApi();
  const targetUrl = typeof url === 'string' && url.trim() ? url.trim() : DEFAULT_OVERSEAS_URL;

  return useQuery<OverseasFetchResult>({
    queryKey: ['netdash', 'overseas-ip', targetUrl],
    queryFn: ({ signal }) =>
      fetchOverseasIp(targetUrl, {
        signal,
        fetchFn: api.fetchFn
      }),
    enabled,
    staleTime: Infinity,
    gcTime: 1000 * 60 * 30,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false
  });
}
