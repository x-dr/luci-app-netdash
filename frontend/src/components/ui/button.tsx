import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] text-[13px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--nd-primary)]/40 disabled:pointer-events-none disabled:opacity-50 cursor-pointer select-none',
  {
    variants: {
      variant: {
        default:
          'border border-[var(--nd-border-strong)] bg-[var(--nd-card)] text-[var(--nd-ink)] hover:bg-[var(--nd-surface-hover)]',
        primary:
          'border border-transparent bg-[var(--nd-up)] text-white hover:brightness-105 dark:text-slate-950 font-semibold',
        secondary:
          'border border-[var(--nd-border)] bg-[var(--nd-surface)] text-[var(--nd-ink-2)] hover:bg-[var(--nd-surface-hover)] hover:text-[var(--nd-ink)]',
        ghost:
          'border border-transparent bg-transparent text-[var(--nd-ink-2)] hover:bg-[var(--nd-surface-hover)] hover:text-[var(--nd-ink)]',
        destructive:
          'border border-[var(--nd-danger-border)] bg-[var(--nd-danger-bg)] text-[var(--nd-danger)] hover:brightness-95 font-medium',
        destructiveSolid:
          'border border-transparent bg-[var(--nd-danger)] text-white hover:brightness-105 font-semibold'
      },
      size: {
        xs: 'h-7 px-2.5 text-xs rounded-[8px]',
        sm: 'h-8 px-3 text-[12.5px]',
        default: 'h-9 px-3.5',
        icon: 'h-8 w-8 p-0'
      }
    },
    defaultVariants: {
      variant: 'default',
      size: 'default'
    }
  }
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export { buttonVariants };
