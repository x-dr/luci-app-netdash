import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-tight whitespace-nowrap',
  {
    variants: {
      tone: {
        default: 'bg-[var(--nd-surface)] text-[var(--nd-ink-2)] border-[var(--nd-border)]',
        muted: 'bg-[var(--nd-surface)] text-[var(--nd-muted)] border-[var(--nd-border)]',
        ok: 'bg-[var(--nd-ok-bg)] text-[var(--nd-ok)] border-[var(--nd-ok-border)]',
        warn: 'bg-[var(--nd-warn-bg)] text-[var(--nd-warn)] border-[var(--nd-warn-border)]',
        danger: 'bg-[var(--nd-danger-bg)] text-[var(--nd-danger)] border-[var(--nd-danger-border)]',
        fakeip: 'bg-[var(--nd-fakeip-bg)] text-[var(--nd-fakeip)] border-[var(--nd-fakeip-border)]',
        up: 'bg-sky-500/10 text-[var(--nd-up)] border-sky-500/25',
        down: 'bg-orange-500/10 text-[var(--nd-down)] border-orange-500/25'
      }
    },
    defaultVariants: {
      tone: 'muted'
    }
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, tone, ...props }: BadgeProps) {
  return (
    <span data-slot="badge" className={cn(badgeVariants({ tone }), className)} {...props} />
  );
}
