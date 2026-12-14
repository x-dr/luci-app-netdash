import { Cable, EthernetPort, Usb } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatSpeed } from '@/lib/format';
import type { EthPortInfo, UsbPortInfo } from '@/types/api';
import { cn } from '@/lib/utils';

export function PortsCard({
  ports,
  usbPorts
}: {
  ports?: EthPortInfo[];
  usbPorts?: UsbPortInfo[];
}) {
  const eth = ports || [];
  const usb = usbPorts || [];
  const total = eth.length + usb.length;
  if (!total) return null;

  const upCount = eth.filter((p) => p?.up).length + usb.filter((u) => u?.up).length;

  return (
    <Card className="flex h-full flex-col">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2.5">
          <CardTitle>
            <EthernetPort className="h-4 w-4 text-[var(--nd-muted)]" aria-hidden="true" />
            <h3>物理接口</h3>
          </CardTitle>
          <span className="rounded-full bg-[var(--nd-surface)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--nd-muted)]">
            已连接 {upCount} / {total}
          </span>
        </div>

        <div className="flex items-center gap-3 text-[12px] text-[var(--nd-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <i className="h-2 w-2 rounded-full bg-[var(--nd-ok)]" />
            已连接
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="h-2 w-2 rounded-full bg-[var(--nd-border-strong)]" />
            未连接
          </span>
        </div>
      </CardHeader>

      <CardContent>
        <div className="flex flex-wrap items-stretch gap-2.5">
          {eth.map((p) => {
            const isWan = p.role === 'wan';
            const spdText = p.up ? formatSpeed(p.speed) : '未连接';
            return (
              <div
                key={p.name}
                title={`${p.label} (${p.name}) · ${spdText}${p.duplex ? ` · ${p.duplex}` : ''}`}
                className={cn(
                  'flex min-w-[82px] flex-col items-center gap-1 rounded-[11px] border px-3 py-2.5 text-center transition-colors',
                  p.up
                    ? 'border-[var(--nd-ok-border)] bg-[var(--nd-ok-bg)]'
                    : 'border-[var(--nd-border)] bg-[var(--nd-surface)] opacity-75'
                )}
              >
                <div className="relative flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--nd-bg)]/80 border border-[var(--nd-border)]">
                  {p.media === 'sfp' ? (
                    <Cable
                      className={cn('h-4 w-4', p.up ? 'text-[var(--nd-ok)]' : 'text-[var(--nd-muted)]')}
                      aria-hidden="true"
                    />
                  ) : (
                    <EthernetPort
                      className={cn('h-4 w-4', p.up ? 'text-[var(--nd-ok)]' : 'text-[var(--nd-muted)]')}
                      aria-hidden="true"
                    />
                  )}
                  {isWan ? (
                    <span className="absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--nd-up)] text-[9px] font-bold text-white">
                      W
                    </span>
                  ) : null}
                </div>
                <div className="text-[12px] font-semibold text-[var(--nd-ink)]">{p.label}</div>
                <div
                  className={cn(
                    'text-[11px] font-medium',
                    p.up ? 'text-[var(--nd-ok)]' : 'text-[var(--nd-muted)]'
                  )}
                >
                  {spdText}
                </div>
              </div>
            );
          })}

          {usb.length > 0 && eth.length > 0 ? (
            <div className="mx-1 self-stretch border-l border-[var(--nd-border)]" aria-hidden="true" />
          ) : null}

          {usb.map((u, idx) => {
            const sub = u.up ? u.product || u.usb_gen || '已连接' : u.usb_gen || '未连接';
            return (
              <div
                key={`${u.label}-${idx}`}
                title={`${u.label} · ${sub}`}
                className={cn(
                  'flex min-w-[82px] flex-col items-center gap-1 rounded-[11px] border px-3 py-2.5 text-center transition-colors',
                  u.up
                    ? 'border-[var(--nd-ok-border)] bg-[var(--nd-ok-bg)]'
                    : 'border-[var(--nd-border)] bg-[var(--nd-surface)] opacity-75'
                )}
              >
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--nd-bg)]/80 border border-[var(--nd-border)]">
                  <Usb
                    className={cn('h-4 w-4', u.up ? 'text-[var(--nd-ok)]' : 'text-[var(--nd-muted)]')}
                    aria-hidden="true"
                  />
                </div>
                <div className="text-[12px] font-semibold text-[var(--nd-ink)]">{u.label}</div>
                <div
                  className={cn(
                    'text-[11px] font-medium',
                    u.up ? 'text-[var(--nd-ok)]' : 'text-[var(--nd-muted)]'
                  )}
                >
                  {u.up ? u.usb_gen || '已连接' : '未连接'}
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
