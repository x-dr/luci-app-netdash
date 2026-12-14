import { ChevronRight, Wifi } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { RadioInfo } from '@/types/api';
import { cn } from '@/lib/utils';

export function WifiCard({
  radios,
  manageUrl
}: {
  radios: RadioInfo[] | undefined;
  manageUrl?: string;
}) {
  if (!radios || !radios.length) return null;

  return (
    <Card className="flex h-full flex-col">
      <CardHeader>
        <CardTitle>
          <Wifi className="h-4 w-4 text-[var(--nd-muted)]" aria-hidden="true" />
          <h3>无线网络</h3>
        </CardTitle>
        {manageUrl ? (
          <a
            href={manageUrl}
            className="inline-flex items-center gap-0.5 text-[12.5px] font-medium text-[var(--nd-up)] hover:underline"
          >
            管理
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        ) : null}
      </CardHeader>

      <CardContent className="flex flex-col gap-2">
        {radios.map((r) => {
          const bandStr = String(r.band || '');
          const bShort = bandStr.includes('6') ? '6G' : bandStr.includes('5') ? '5G' : '2.4G';
          const metaParts: string[] = [];
          if (r.channel != null) metaParts.push(`信道 ${r.channel}`);
          if (r.htmode) metaParts.push(r.htmode);

          return (
            <div
              key={`${r.device}-${r.ssid || ''}`}
              className="flex items-center gap-2.5 rounded-[10px] border border-[var(--nd-border)] bg-[var(--nd-surface)] px-3 py-2"
            >
              <span
                className={cn(
                  'inline-flex w-10 shrink-0 justify-center rounded-md px-1.5 py-0.5 text-[11px] font-bold',
                  bShort === '6G'
                    ? 'bg-[var(--nd-fakeip-bg)] text-[var(--nd-fakeip)]'
                    : bShort === '5G'
                      ? 'bg-sky-500/12 text-[var(--nd-up)]'
                      : 'bg-orange-500/12 text-[var(--nd-down)]'
                )}
              >
                {bShort}
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[13px] font-semibold text-[var(--nd-ink)]" title={r.ssid || r.device}>
                    {r.ssid || r.device}
                  </span>
                  {r.encryption ? (
                    <span className="shrink-0 rounded bg-[var(--nd-bg)] px-1.5 py-0.5 text-[10.5px] text-[var(--nd-muted)] border border-[var(--nd-border)]">
                      {r.encryption}
                    </span>
                  ) : null}
                </div>
                <div className="truncate text-[11.5px] text-[var(--nd-muted)]">
                  {metaParts.join(' · ') || r.device}
                </div>
              </div>

              <span className="shrink-0 text-[12.5px] font-semibold text-[var(--nd-ink-2)]">
                {r.clients || 0} 台
              </span>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
