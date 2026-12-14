import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export function Tabs({ className, ...props }: ComponentProps<typeof BaseTabs.Root>) {
  return <BaseTabs.Root className={cn('flex flex-col', className)} {...props} />;
}

export function TabsList({ className, ...props }: ComponentProps<typeof BaseTabs.List>) {
  return (
    <BaseTabs.List
      className={cn(
        'inline-flex items-center gap-0.5 rounded-[10px] border border-[var(--nd-border)] bg-[var(--nd-surface)] p-0.5',
        className
      )}
      {...props}
    />
  );
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof BaseTabs.Tab>) {
  return (
    <BaseTabs.Tab
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-[8px] px-2.5 py-1 text-[12.5px] font-medium text-[var(--nd-muted)] transition-all outline-none cursor-pointer select-none hover:text-[var(--nd-ink)] focus-visible:ring-2 focus-visible:ring-[var(--nd-up)]/40 data-[active]:bg-[var(--nd-card)] data-[active]:text-[var(--nd-ink)] data-[active]:shadow-xs',
        className
      )}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }: ComponentProps<typeof BaseTabs.Panel>) {
  return <BaseTabs.Panel className={cn('outline-none', className)} {...props} />;
}
