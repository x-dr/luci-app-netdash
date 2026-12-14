import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Download, Settings, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ModalDialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SimpleSelect, type SelectOption } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  useConfigExportMutation,
  useConfigImportMutation,
  useSettingsSaveMutation
} from '@/hooks/useMutations';
import { copyText, DEFAULT_OVERSEAS_URL, isSafeHttpUrl, triggerJsonDownload } from '@/lib/format';
import { useNetdashStore } from '@/store/useNetdashStore';
import type { SnapshotResponse } from '@/types/api';

const TEMP_LAYOUT_OPTIONS: SelectOption[] = [
  { value: 'grid', label: '双列并排（默认）' },
  { value: 'stack', label: '纵向对齐' }
];

export function SettingsModal({ snap }: { snap?: SnapshotResponse }) {
  const open = useNetdashStore((s) => s.settingsOpen);
  const setOpen = useNetdashStore((s) => s.setSettingsOpen);
  const pushToast = useNetdashStore((s) => s.pushToast);

  const wanLabelId = useId();
  const tempLayoutLabelId = useId();
  const urlErrorId = useId();

  const settingsSave = useSettingsSaveMutation();
  const configExport = useConfigExportMutation();
  const configImport = useConfigImportMutation();

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const s = snap?.settings;
  const boardModel = snap?.board?.model || 'OpenWrt';

  const [brandTitle, setBrandTitle] = useState('');
  const [wan, setWan] = useState('auto');
  const [tempLayout, setTempLayout] = useState<'grid' | 'stack'>('grid');
  const [domesticAuto, setDomesticAuto] = useState(true);
  const [overseasEnabled, setOverseasEnabled] = useState(true);
  const [overseasUrl, setOverseasUrl] = useState(DEFAULT_OVERSEAS_URL);
  const [urlError, setUrlError] = useState('');

  useEffect(() => {
    if (!open) return;
    setBrandTitle(s?.brand_title || '');
    setWan(s?.wan || 'auto');
    setTempLayout(s?.temp_layout === 'stack' ? 'stack' : 'grid');
    setDomesticAuto(s?.domestic_ip_auto !== false);
    setOverseasEnabled(s?.overseas_ip_enabled !== false);
    setOverseasUrl(s?.overseas_ip_url || DEFAULT_OVERSEAS_URL);
    setUrlError('');
  }, [open, s]);

  const wanOptions = useMemo<SelectOption[]>(() => {
    const opts: SelectOption[] = [{ value: 'auto', label: '自动识别（推荐，支持多 WAN 与旁路由）' }];
    const seen = new Set<string>(['auto']);
    for (const iface of s?.interfaces || []) {
      if (!iface?.name || seen.has(iface.name)) continue;
      seen.add(iface.name);
      opts.push({
        value: iface.name,
        label: `${iface.name}${iface.proto ? ` (${iface.proto})` : ''}${iface.up ? '' : ' [离线]'}`
      });
    }
    if (wan && !seen.has(wan)) {
      opts.push({ value: wan, label: `${wan}（自定义）` });
    }
    return opts;
  }, [s?.interfaces, wan]);

  const handleSubmit = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (settingsSave.isPending) return;
    const urlVal = overseasUrl.trim() || DEFAULT_OVERSEAS_URL;
    if (!isSafeHttpUrl(urlVal)) {
      setUrlError('请输入以 http:// 或 https:// 开头的有效地址');
      pushToast('境外出口 IP 接口地址无效', 'error');
      return;
    }
    setUrlError('');
    settingsSave.mutate(
      {
        wan: wan || 'auto',
        brand_title: brandTitle.trim(),
        temp_layout: tempLayout,
        domestic_ip_auto: domesticAuto,
        overseas_ip_enabled: overseasEnabled,
        overseas_ip_url: urlVal
      },
      {
        onSuccess: (res) => {
          if (res?.ok) setOpen(false);
        }
      }
    );
  };

  const handleExport = () => {
    configExport.mutate(undefined, {
      onSuccess: async (res) => {
        if (res?.ok && res.backup) {
          const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
          const ok = triggerJsonDownload(`netdash-backup-${stamp}.json`, res.backup);
          if (!ok) await copyText(JSON.stringify(res.backup, null, 2));
          pushToast(ok ? '已导出配置备份 JSON' : '已复制配置备份 JSON 到剪贴板');
        } else {
          pushToast('导出配置失败', 'error');
        }
      },
      onError: () => pushToast('导出配置失败', 'error')
    });
  };

  const handleFileChange = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || '');
      configImport.mutate(raw, {
        onSuccess: (res) => {
          if (res?.ok) setOpen(false);
        }
      });
    };
    reader.readAsText(file);
  };

  return (
    <ModalDialog
      open={open}
      onOpenChange={setOpen}
      variant="modal"
      title="仪表盘设置"
      icon={<Settings className="h-4 w-4 text-[var(--nd-muted)]" aria-hidden="true" />}
      closeLabel="关闭设置弹窗"
    >
      <div className="flex flex-col gap-5">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="nd-set-title" className="text-[12.5px] font-medium text-[var(--nd-ink-2)]">
              页头自定义标题
            </label>
            <Input
              id="nd-set-title"
              maxLength={48}
              autoComplete="off"
              placeholder={`${boardModel}（留空自动读取设备型号）`}
              value={brandTitle}
              onChange={(e) => setBrandTitle(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label id={wanLabelId} className="text-[12.5px] font-medium text-[var(--nd-ink-2)]">
                监控上联接口
              </label>
              <SimpleSelect
                value={wan}
                onValueChange={setWan}
                options={wanOptions}
                ariaLabelledBy={wanLabelId}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label id={tempLayoutLabelId} className="text-[12.5px] font-medium text-[var(--nd-ink-2)]">
                双温度排布方式
              </label>
              <SimpleSelect
                value={tempLayout}
                onValueChange={(v) => setTempLayout(v === 'stack' ? 'stack' : 'grid')}
                options={TEMP_LAYOUT_OPTIONS}
                ariaLabelledBy={tempLayoutLabelId}
              />
            </div>
          </div>

          <div className="flex flex-col gap-2.5 rounded-[12px] border border-[var(--nd-border)] bg-[var(--nd-surface)]/55 p-3">
            <label className="flex items-start justify-between gap-3 cursor-pointer">
              <div className="flex min-w-0 flex-col gap-0.5">
                <strong className="text-[13px] font-semibold text-[var(--nd-ink)]">
                  境内公网 IP 自动刷新
                </strong>
                <span className="text-[11.5px] text-[var(--nd-muted)]">
                  开机、WAN 重连与每 12 小时由路由器自动探测（B 站 → 腾讯兜底）
                </span>
              </div>
              <Switch checked={domesticAuto} onCheckedChange={setDomesticAuto} />
            </label>

            <div className="h-px bg-[var(--nd-border)]" />

            <label className="flex items-start justify-between gap-3 cursor-pointer">
              <div className="flex min-w-0 flex-col gap-0.5">
                <strong className="text-[13px] font-semibold text-[var(--nd-ink)]">
                  境外出口 IP 浏览器直查
                </strong>
                <span className="text-[11.5px] text-[var(--nd-muted)]">
                  由当前浏览器直连请求（不落盘、切换代理节点后可即时刷新）
                </span>
              </div>
              <Switch checked={overseasEnabled} onCheckedChange={setOverseasEnabled} />
            </label>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="nd-set-ovs-url" className="text-[12.5px] font-medium text-[var(--nd-ink-2)]">
              境外出口 IP 查询接口（需支持 CORS）
            </label>
            <Input
              id="nd-set-ovs-url"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              required
              aria-invalid={urlError ? true : undefined}
              aria-describedby={urlError ? urlErrorId : undefined}
              placeholder={DEFAULT_OVERSEAS_URL}
              value={overseasUrl}
              onChange={(e) => {
                setOverseasUrl(e.target.value);
                if (urlError) setUrlError('');
              }}
            />
            {urlError ? (
              <span id={urlErrorId} role="alert" className="text-[11.5px] text-[var(--nd-danger)]">
                {urlError}
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <Button type="button" variant="default" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button type="submit" variant="primary" disabled={settingsSave.isPending}>
              {settingsSave.isPending ? '保存中…' : '保存设置'}
            </Button>
          </div>
        </form>

        {/* Backup & Restore */}
        <section className="flex flex-col gap-2.5 border-t border-[var(--nd-border)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <h2 className="text-[13.5px] font-semibold text-[var(--nd-ink)]">配置备份与恢复</h2>
            <span className="text-[11.5px] text-[var(--nd-muted)]">含基础设置与全部自定义设备名/图标</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={configExport.isPending}
              onClick={handleExport}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              导出 JSON 备份
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={configImport.isPending}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              导入 JSON 恢复
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              aria-label="选择要导入的配置 JSON 文件"
              className="sr-only"
              onChange={handleFileChange}
            />
          </div>
        </section>
      </div>
    </ModalDialog>
  );
}
