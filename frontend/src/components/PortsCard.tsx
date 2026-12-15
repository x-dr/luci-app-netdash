import { Cable, EthernetPort, Usb } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatSpeed } from '@/lib/format';
import type { EthPortInfo, UsbPortInfo } from '@/types/api';
import { cn } from '@/lib/utils';

export function PortsCard({
  ports,
  usbPorts,
  compact = false,
  className
}: {
  ports?: EthPortInfo[];
  usbPorts?: UsbPortInfo[];
  compact?: boolean;
  className?: string;
}) {
  const eth = ports || [];
  const usb = usbPorts || [];
  const total = eth.length + usb.length;
  if (!total) return null;

  const upCount = eth.filter((p) => p?.up).length + usb.filter((u) => u?.up).length;

  return (
    <Card className={cn('@container/ports flex h-full flex-col', className)}>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>
            <EthernetPort className="h-4 w-4 text-[var(--nd-muted)]" aria-hidden="true" />
            <h2>物理接口</h2>
          </CardTitle>
          <span className="rounded-full bg-[var(--nd-surface)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--nd-muted)]">
            已连接 {upCount} / {total}
          </span>
        </div>

        <div className="flex items-center gap-3 text-[12px] text-[var(--nd-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <i className="h-2 w-2 rounded-full bg-[var(--nd-ok)]" aria-hidden="true" />
            已连接
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="h-2 w-2 rounded-full bg-[var(--nd-border-strong)]" aria-hidden="true" />
            未连接
          </span>
        </div>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col justify-center gap-3">
        {eth.length > 0 ? (
          <div
            className={cn(
              compact
                ? 'grid grid-cols-2 gap-2.5 @[330px]/ports:grid-cols-[repeat(auto-fit,minmax(84px,1fr))]'
                : 'grid grid-cols-2 gap-2.5 @[330px]/ports:grid-cols-4 @[560px]/ports:grid-cols-[repeat(auto-fill,minmax(92px,1fr))]'
            )}
          >
            {eth.map((p) => {
              const isWan = p.role === 'wan';
              const spdText = p.up ? formatSpeed(p.speed) : '未连接';
              return (
                <div
                  key={p.name}
                  title={`${p.label} (${p.name}) · ${spdText}${p.duplex ? ` · ${p.duplex}` : ''}`}
                  className={cn(
                    'flex min-w-0 flex-col items-center gap-1 rounded-[11px] border px-2 py-2.5 text-center transition-colors',
                    p.up
                      ? 'border-[var(--nd-ok-border)] bg-[var(--nd-ok-bg)]'
                      : 'border-[var(--nd-border)] bg-[var(--nd-surface)]'
                  )}
                >
                  <div className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--nd-border)] bg-[var(--nd-bg)]/85">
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
                      <span
                        aria-label="WAN 上联口"
                        className="absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--nd-up)] text-[9px] font-bold text-white dark:text-slate-950"
                      >
                        W
                      </span>
                    ) : null}
                  </div>
                  <div className="w-full truncate text-[12px] font-semibold text-[var(--nd-ink)]">
                    {p.label}
                  </div>
                  <div
                    className={cn(
                      'w-full truncate text-[11px] font-medium',
                      p.up ? 'text-[var(--nd-ok)]' : 'text-[var(--nd-muted)]'
                    )}
                  >
                    {spdText}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        {usb.length > 0 ? (
          <div className={cn(eth.length > 0 && 'border-t border-[var(--nd-border)] pt-3')}>
            <div
              className={cn(
                compact
                  ? 'grid grid-cols-2 gap-2.5 @[330px]/ports:grid-cols-[repeat(auto-fit,minmax(84px,1fr))]'
                  : 'grid grid-cols-2 gap-2.5 @[330px]/ports:grid-cols-4 @[560px]/ports:grid-cols-[repeat(auto-fill,minmax(92px,1fr))]'
              )}
            >
              {usb.map((u, idx) => {
                const sub = u.up ? u.product || u.usb_gen || '已连接' : u.usb_gen || '未连接';
                return (
                  <div
                    key={`${u.label}-${idx}`}
                    title={`${u.label} · ${sub}`}
                    className={cn(
                      'flex min-w-0 flex-col items-center gap-1 rounded-[11px] border px-2 py-2.5 text-center transition-colors',
                      u.up
                        ? 'border-[var(--nd-ok-border)] bg-[var(--nd-ok-bg)]'
                        : 'border-[var(--nd-border)] bg-[var(--nd-surface)]'
                    )}
                  >
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--nd-border)] bg-[var(--nd-bg)]/85">
                      <Usb
                        className={cn('h-4 w-4', u.up ? 'text-[var(--nd-ok)]' : 'text-[var(--nd-muted)]')}
                        aria-hidden="true"
                      />
                    </div>
                    <div className="w-full truncate text-[12px] font-semibold text-[var(--nd-ink)]">
                      {u.label}
                    </div>
                    <div
                      className={cn(
                        'w-full truncate text-[11px] font-medium',
                        u.up ? 'text-[var(--nd-ok)]' : 'text-[var(--nd-muted)]'
                      )}
                    >
                      {u.up ? u.usb_gen || '已连接' : '未连接'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
