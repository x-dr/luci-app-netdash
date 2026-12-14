import { ConfirmDialog } from '@/components/ui/alert-dialog';
import { useRebootMutation } from '@/hooks/useMutations';
import { useNetdashStore } from '@/store/useNetdashStore';

export function RebootDialog() {
  const open = useNetdashStore((s) => s.rebootOpen);
  const setOpen = useNetdashStore((s) => s.setRebootOpen);
  const reboot = useRebootMutation();

  const handleConfirm = () => {
    setOpen(false);
    reboot.mutate();
  };

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={setOpen}
      title="重启路由器"
      description="重启期间网络会暂时断开，确定继续吗？"
      cancelLabel="取消"
      confirmLabel="确定重启"
      busy={reboot.isPending}
      onConfirm={handleConfirm}
    />
  );
}
