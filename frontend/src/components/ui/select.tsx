import { Select as BaseSelect } from '@base-ui/react/select';
import { Check, ChevronDown } from 'lucide-react';
import { usePortalContainer } from '@/hooks/useNetdashApi';
import { cn } from '@/lib/utils';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SimpleSelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  size?: 'sm' | 'default';
}

export function SimpleSelect({
  value,
  onValueChange,
  options,
  placeholder,
  ariaLabel,
  className,
  size = 'default'
}: SimpleSelectProps) {
  const portalContainer = usePortalContainer();
  const selectedOption = options.find((o) => o.value === value);

  return (
    <BaseSelect.Root
      value={value}
      onValueChange={(next) => {
        if (next != null) onValueChange(String(next));
      }}
    >
      <BaseSelect.Trigger
        aria-label={ariaLabel}
        className={cn(
          'inline-flex items-center justify-between gap-2 rounded-[9px] border border-[var(--nd-border-strong)] bg-[var(--nd-card)] text-[var(--nd-ink)] outline-none transition-colors hover:bg-[var(--nd-surface-hover)] focus-visible:border-[var(--nd-up)] focus-visible:ring-2 focus-visible:ring-[var(--nd-up)]/20 cursor-pointer select-none',
          size === 'sm' ? 'h-8 px-2.5 text-[12.5px]' : 'h-9 px-3 text-[13px] w-full',
          className
        )}
      >
        <BaseSelect.Value className="truncate">
          {selectedOption ? selectedOption.label : placeholder || value}
        </BaseSelect.Value>
        <BaseSelect.Icon className="shrink-0 text-[var(--nd-muted)]">
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal container={portalContainer}>
        <BaseSelect.Positioner sideOffset={6} alignItemWithTrigger={false} className="z-70 outline-none">
          <BaseSelect.Popup className="max-h-64 min-w-[var(--anchor-width)] overflow-y-auto rounded-[11px] border border-[var(--nd-border-strong)] bg-[var(--nd-card)] p-1 text-[var(--nd-ink)] shadow-[var(--nd-shadow-lg)] outline-none nd-scroll">
            <BaseSelect.List>
              {options.map((opt) => (
                <BaseSelect.Item
                  key={opt.value}
                  value={opt.value}
                  className="relative flex cursor-pointer select-none items-center justify-between gap-2 rounded-[7px] px-2.5 py-1.5 text-[12.5px] text-[var(--nd-ink)] outline-none data-[highlighted]:bg-[var(--nd-surface-hover)] data-[selected]:font-semibold data-[selected]:text-[var(--nd-up)]"
                >
                  <BaseSelect.ItemText className="truncate">{opt.label}</BaseSelect.ItemText>
                  <BaseSelect.ItemIndicator className="shrink-0 text-[var(--nd-up)]">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  </BaseSelect.ItemIndicator>
                </BaseSelect.Item>
              ))}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}
