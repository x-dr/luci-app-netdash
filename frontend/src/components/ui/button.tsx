import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'nd-touch-target inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] text-[13px] font-medium transition-[background-color,border-color,color,filter,opacity] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] disabled:pointer-events-none disabled:opacity-50 cursor-pointer select-none',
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
          'border border-transparent bg-[var(--nd-danger)] text-white hover:brightness-105 dark:text-slate-950 font-semibold'
      },
      size: {
        xs: 'min-h-7 px-2.5 py-1 text-xs rounded-[8px]',
        sm: 'min-h-8 px-3 py-1 text-[12.5px]',
        default: 'min-h-9 px-3.5 py-1.5',
        icon: 'min-h-9 min-w-9 p-0'
      }
    },
    defaultVariants: {
      variant: 'default',
      size: 'default'
    }
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant, size, type = 'button', ...props },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
});

export { buttonVariants };
