import * as React from 'react';
import { cn } from '@/lib/utils';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {}

export function Input({ className, type = 'text', ...props }: InputProps) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'flex h-9 w-full rounded-[9px] border border-[var(--nd-border-strong)] bg-[var(--nd-bg)] px-3 py-1.5 text-[13px] text-[var(--nd-ink)] placeholder:text-[var(--nd-muted)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nd-up)] focus-visible:border-[var(--nd-up)] disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      {...props}
    />
  );
}
