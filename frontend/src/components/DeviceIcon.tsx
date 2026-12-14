import {
  Cpu,
  Laptop,
  Monitor,
  Router,
  Server,
  Smartphone,
  Tablet,
  Tv
} from 'lucide-react';
import type { DeviceIconKey } from '@/lib/format';

export function DeviceIcon({ kind, className }: { kind: DeviceIconKey; className?: string }) {
  const props = { className: className || 'h-4 w-4 shrink-0', 'aria-hidden': true as const };
  switch (kind) {
    case 'laptop':
      return <Laptop {...props} />;
    case 'phone':
      return <Smartphone {...props} />;
    case 'tablet':
      return <Tablet {...props} />;
    case 'server':
      return <Server {...props} />;
    case 'tv':
      return <Tv {...props} />;
    case 'iot':
      return <Cpu {...props} />;
    case 'router':
      return <Router {...props} />;
    default:
      return <Monitor {...props} />;
  }
}
