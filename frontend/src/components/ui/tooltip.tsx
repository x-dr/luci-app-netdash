import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip';
import type { ReactNode } from 'react';
import { usePortalContainer } from '@/hooks/useNetdashApi';

export function TooltipProvider({ children }: { children: ReactNode }) {
  return <BaseTooltip.Provider delay={260}>{children}</BaseTooltip.Provider>;
}

export function SimpleTooltip({
  content,
  children
}: {
  content: ReactNode;
  children: ReactNode;
}) {
  const portalContainer = usePortalContainer();
  if (!content) return <>{children}</>;

  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger render={<span className="inline-flex min-w-0 max-w-full" />}>
        {children}
      </BaseTooltip.Trigger>
      <BaseTooltip.Portal container={portalContainer}>
        <BaseTooltip.Positioner sideOffset={6} className="z-80">
          <BaseTooltip.Popup className="max-w-[300px] break-words rounded-lg border border-[var(--nd-border-strong)] bg-[var(--nd-ink)] px-2.5 py-1.5 text-[12px] leading-snug text-[var(--nd-bg)] shadow-md">
            {content}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}
