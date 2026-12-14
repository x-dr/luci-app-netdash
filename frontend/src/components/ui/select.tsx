import { Select as BaseSelect } from '@base-ui/react/select';
import { Check, ChevronDown } from 'lucide-react';
import { usePortalContainer } from '@/hooks/useNetdashApi';
import { cn } from '@/lib/utils';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SimpleSelectProps {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  className?: string;
  size?: 'sm' | 'default';
}

export function SimpleSelect({
  id,
  value,
  onValueChange,
  options,
  placeholder,
  ariaLabel,
  ariaLabelledBy,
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
        id={id}
        aria-label={ariaLabelledBy ? undefined : ariaLabel}
        aria-labelledby={ariaLabelledBy}
        className={cn(
          'nd-touch-target inline-flex items-center justify-between gap-2 rounded-[9px] border border-[var(--nd-border-strong)] bg-[var(--nd-card)] text-[var(--nd-ink)] outline-none transition-colors hover:bg-[var(--nd-surface-hover)] focus-visible:border-[var(--nd-up)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nd-up)] cursor-pointer select-none',
          size === 'sm' ? 'min-h-8 px-2.5 py-1 text-[12.5px]' : 'min-h-9 w-full px-3 py-1.5 text-[13px]',
          className
        )}
      >
        <BaseSelect.Value className="min-w-0 truncate text-left">
          {selectedOption ? selectedOption.label : placeholder || value}
        </BaseSelect.Value>
        <BaseSelect.Icon className="shrink-0 text-[var(--nd-muted)]">
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal container={portalContainer}>
        <BaseSelect.Positioner sideOffset={6} alignItemWithTrigger={false} className="z-[1100] outline-none">
          <BaseSelect.Popup className="max-h-[min(16rem,50dvh)] min-w-[var(--anchor-width)] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-[11px] border border-[var(--nd-border-strong)] bg-[var(--nd-card)] p-1 text-[var(--nd-ink)] shadow-[var(--nd-shadow-lg)] outline-none nd-scroll">
            <BaseSelect.List>
              {options.map((opt) => (
                <BaseSelect.Item
                  key={opt.value}
                  value={opt.value}
                  className="nd-touch-item relative flex cursor-pointer select-none items-center justify-between gap-2 rounded-[7px] px-2.5 py-1.5 text-[12.5px] text-[var(--nd-ink)] outline-none data-[highlighted]:bg-[var(--nd-surface-hover)] data-[selected]:font-semibold data-[selected]:text-[var(--nd-up)]"
                >
                  <BaseSelect.ItemText className="min-w-0 truncate">{opt.label}</BaseSelect.ItemText>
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
