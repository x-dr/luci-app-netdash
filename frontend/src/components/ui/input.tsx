import * as React from 'react';
import { cn } from '@/lib/utils';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {}

export function Input({ className, type = 'text', ...props }: InputProps) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'nd-touch-target flex min-h-9 w-full rounded-[9px] border border-[var(--nd-border-strong)] bg-[var(--nd-bg)] px-3 py-1.5 text-[13px] text-[var(--nd-ink)] placeholder:text-[var(--nd-muted)] transition-[border-color,box-shadow] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] focus-visible:border-[var(--nd-up)] disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      {...props}
    />
  );
}
