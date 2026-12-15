import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NetdashApp } from '@/components/NetdashApp';
import { mount } from '@/entry-luci';
import { createMockApi } from '@/lib/mock-api';
import { useNetdashStore } from '@/store/useNetdashStore';

function renderDashboard() {
  const api = createMockApi();
  const settingsSaveSpy = vi.spyOn(api, 'settingsSave');
  const deviceSaveSpy = vi.spyOn(api, 'deviceSave');
  const staticIpSaveSpy = vi.spyOn(api, 'staticIpSave');
  const rebootSpy = vi.spyOn(api, 'reboot');
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false }
    }
  });
  const utils = render(<NetdashApp api={api} isDark={false} queryClient={queryClient} />);
  return { ...utils, api, settingsSaveSpy, deviceSaveSpy, staticIpSaveSpy, rebootSpy };
}

describe('NetdashApp integration', () => {
  beforeEach(() => {
    useNetdashStore.getState().resetForTests();
  });

  it('renders overview KPI cards, hardware/NSS status, Wi-Fi, and physical ports cleanly', async () => {
    renderDashboard();

    expect(screen.getByRole('heading', { level: 1, name: 'Qihoo 360V6' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('tabpanel', { name: '概览' })).toBeInTheDocument();
    expect(screen.getByText('网络正常')).toBeInTheDocument();
    expect(screen.getByText('NSS 硬件加速')).toBeInTheDocument();
    expect(screen.getByText('63.1°C')).toBeInTheDocument();
    expect(screen.getByText('HomeNet-5G')).toBeInTheDocument();
    expect(screen.getByText('物理接口')).toBeInTheDocument();
    // Clients table lives in its own top-level tab now
    expect(screen.queryByLabelText('搜索客户端')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /客户端/ })).toBeInTheDocument();

    // Overseas exit IP loads via browser direct fetch
    await waitFor(() => {
      expect(screen.getByText('104.28.204.77')).toBeInTheDocument();
    });
    expect(screen.getByText('SG·SIN')).toBeInTheDocument();
  });

  it('switches traffic chart ranges and navigates to Clients tab via header tab or status banner', async () => {
    const user = userEvent.setup();
    renderDashboard();

    await user.click(screen.getByRole('tab', { name: '今日' }));
    expect(screen.getByRole('img', { name: '今日 24 小时每小时流量分布' })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: '7 天' }));
    expect(screen.getByRole('img', { name: '近 7 天每日流量统计' })).toBeInTheDocument();

    // Jump to Clients tab via StatusBanner shortcut
    await user.click(screen.getByRole('button', { name: /台在线客户端/ }));
    expect(screen.getByText('MacBook-Pro')).toBeInTheDocument();
    expect(screen.getByText('Synology-NAS')).toBeInTheDocument();

    const search = screen.getByLabelText('搜索客户端');
    await user.type(search, 'Synology-NAS');
    expect(screen.getByText('Synology-NAS')).toBeInTheDocument();
    expect(screen.queryByText('iPhone-16-Pro')).not.toBeInTheDocument();
  });

  it('opens client drawer from Clients tab, saves device note & static IP, and jumps to connections tab', async () => {
    const user = userEvent.setup();
    const { deviceSaveSpy, staticIpSaveSpy } = renderDashboard();

    await user.click(screen.getByRole('tab', { name: /客户端/ }));
    await user.click(screen.getByText('MacBook-Pro'));

    await waitFor(() => {
      expect(screen.getByText('无线连接质量')).toBeInTheDocument();
    });

    const nameInput = screen.getByLabelText('自定义设备名');
    await user.clear(nameInput);
    await user.type(nameInput, 'Work-MBP');
    await user.click(screen.getByRole('button', { name: '保存备注' }));

    await waitFor(() => {
      expect(deviceSaveSpy).toHaveBeenCalledWith('a4:83:e7:11:22:33', 'Work-MBP', 'auto', 'auto');
    });

    await user.click(screen.getByRole('button', { name: '保存并生效' }));
    await waitFor(() => {
      expect(staticIpSaveSpy).toHaveBeenCalledWith(
        expect.objectContaining({ mac: 'a4:83:e7:11:22:33', action: 'save', ip: '192.168.1.102' })
      );
    });

    await user.click(screen.getByRole('button', { name: /查看该设备连接/ }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '实时连接监控' })).toBeInTheDocument();
    });
  });

  it('switches to connections tab, renders SVG flow graph and virtualized list table', async () => {
    const user = userEvent.setup();
    renderDashboard();

    await user.click(screen.getByRole('tab', { name: /实时连接/ }));
    await waitFor(() => {
      expect(screen.getByRole('img', { name: '实时网络连接流向关系图' })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: '连接列表' }));
    await waitFor(() => {
      expect(screen.getByRole('region', { name: '实时连接明细表' })).toBeInTheDocument();
    });
  });

  it('opens settings modal, saves settings, and confirms reboot dialog', async () => {
    const user = userEvent.setup();
    const { settingsSaveSpy, rebootSpy } = renderDashboard();

    await user.click(screen.getByRole('button', { name: '打开仪表盘设置' }));
    await waitFor(() => {
      expect(screen.getByText('仪表盘设置')).toBeInTheDocument();
    });

    const titleInput = screen.getByLabelText('页头自定义标题');
    await user.type(titleInput, 'My Router');
    await user.click(screen.getByRole('button', { name: '保存设置' }));

    await waitFor(() => {
      expect(settingsSaveSpy).toHaveBeenCalledWith(
        expect.objectContaining({ brand_title: 'My Router', wan: 'auto' })
      );
    });

    await user.click(screen.getByRole('button', { name: '重启路由器' }));
    await waitFor(() => {
      expect(screen.getByText('重启期间网络会暂时断开，确定继续吗？')).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: '确定重启' }));
    await waitFor(() => {
      expect(rebootSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('mounts cleanly inside Shadow DOM via entry-luci mount() and destroys cleanly', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const api = createMockApi();

    let instance: { destroy: () => void } | null = null;
    await act(async () => {
      instance = mount(host, api);
    });

    const shadowHost = host.querySelector('#netdash-shadow-host');
    expect(shadowHost).not.toBeNull();
    expect(shadowHost?.shadowRoot).not.toBeNull();
    expect(shadowHost?.shadowRoot?.textContent).toContain('路由器状态');
    expect(
      shadowHost?.shadowRoot?.querySelector('style') || shadowHost?.shadowRoot?.adoptedStyleSheets?.length
    ).toBeTruthy();

    await act(async () => {
      instance?.destroy();
    });
    expect(host.querySelector('#netdash-shadow-host')).toBeNull();
    host.remove();
  });
});
