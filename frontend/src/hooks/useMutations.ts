import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNetdashApi } from './useNetdashApi';
import { useNetdashStore } from '@/store/useNetdashStore';
import { SNAPSHOT_QUERY_KEY } from './useSnapshotQuery';
import type { SettingsSavePayload, StaticIpSavePayload } from '@/types/api';

export function usePublicIpRefreshMutation() {
  const api = useNetdashApi();
  const queryClient = useQueryClient();
  const startFastPoll = useNetdashStore((s) => s.startFastPoll);
  const pushToast = useNetdashStore((s) => s.pushToast);

  return useMutation({
    mutationFn: () => api.publicIpRefresh(),
    onSuccess: () => {
      startFastPoll(8);
      setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: SNAPSHOT_QUERY_KEY });
      }, 1200);
    },
    onError: () => {
      pushToast('触发境内公网探测失败', 'error');
    }
  });
}

export function useDeviceSaveMutation() {
  const api = useNetdashApi();
  const queryClient = useQueryClient();
  const pushToast = useNetdashStore((s) => s.pushToast);

  return useMutation({
    mutationFn: (vars: { mac: string; name: string; icon: string; access: string }) =>
      api.deviceSave(vars.mac, vars.name, vars.icon, vars.access),
    onSuccess: (res) => {
      if (res?.ok) {
        pushToast('设备信息已保存');
        queryClient.invalidateQueries({ queryKey: SNAPSHOT_QUERY_KEY });
      } else {
        pushToast(res?.error || '保存设备信息失败', 'error');
      }
    },
    onError: () => {
      pushToast('保存设备信息失败', 'error');
    }
  });
}

export function useStaticIpQuery(mac: string | null) {
  const api = useNetdashApi();
  return useQuery({
    queryKey: ['netdash', 'static-ip', mac],
    queryFn: () => api.staticIpGet(mac || ''),
    enabled: !!mac,
    staleTime: 10_000
  });
}

export function useStaticIpSaveMutation() {
  const api = useNetdashApi();
  const queryClient = useQueryClient();
  const pushToast = useNetdashStore((s) => s.pushToast);

  return useMutation({
    mutationFn: (vars: StaticIpSavePayload) => api.staticIpSave(vars),
    onSuccess: (res, vars) => {
      if (res?.ok) {
        pushToast(
          vars.action === 'delete'
            ? '已解绑静态 IP 并重载 DHCP'
            : `静态 IP ${vars.ip || ''} 已生效`
        );
        queryClient.invalidateQueries({ queryKey: ['netdash', 'static-ip', vars.mac] });
        queryClient.invalidateQueries({ queryKey: SNAPSHOT_QUERY_KEY });
      } else {
        pushToast(res?.error || (vars.action === 'delete' ? '解绑失败' : '分配静态 IP 失败'), 'error');
      }
    },
    onError: (_err, vars) => {
      pushToast(vars.action === 'delete' ? '解绑静态 IP 失败' : '分配静态 IP 失败', 'error');
    }
  });
}

export function useSettingsSaveMutation() {
  const api = useNetdashApi();
  const queryClient = useQueryClient();
  const pushToast = useNetdashStore((s) => s.pushToast);

  return useMutation({
    mutationFn: (vars: SettingsSavePayload) => api.settingsSave(vars),
    onSuccess: (res) => {
      if (res?.ok) {
        pushToast('设置已保存');
        queryClient.invalidateQueries({ queryKey: SNAPSHOT_QUERY_KEY });
      } else {
        pushToast(res?.error || '保存设置失败', 'error');
      }
    },
    onError: () => {
      pushToast('保存设置失败', 'error');
    }
  });
}

export function useConfigExportMutation() {
  const api = useNetdashApi();
  return useMutation({
    mutationFn: () => api.configExport()
  });
}

export function useConfigImportMutation() {
  const api = useNetdashApi();
  const queryClient = useQueryClient();
  const pushToast = useNetdashStore((s) => s.pushToast);

  return useMutation({
    mutationFn: (payload: string) => api.configImport(payload),
    onSuccess: (res) => {
      if (res?.ok) {
        pushToast(`配置已恢复（导入 ${res.devices_imported || 0} 条设备备注）`);
        queryClient.invalidateQueries({ queryKey: SNAPSHOT_QUERY_KEY });
      } else {
        pushToast(res?.error || '导入备份失败', 'error');
      }
    },
    onError: () => {
      pushToast('导入备份失败', 'error');
    }
  });
}

export function useRebootMutation() {
  const api = useNetdashApi();
  const pushToast = useNetdashStore((s) => s.pushToast);

  return useMutation({
    mutationFn: () => api.reboot(),
    onError: () => {
      pushToast('重启命令未能执行', 'error');
    }
  });
}
