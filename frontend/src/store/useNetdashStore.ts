import { create } from 'zustand';
import type { ClientBandFilter, ClientSortKey, ClientTrafficMode } from '@/lib/clients';
import type { HistorySample } from '@/types/api';

export type ActiveTab = 'overview' | 'clients' | 'connections';
export type ChartRange = '15m' | 'today' | '7d';
export type ClientsTab = 'online' | 'offline';
export type ConnectionsView = 'graph' | 'list';
export type ConnectionsGroupBy = 'ip' | 'ip_port' | 'subnet';
export type ConnectionsWeight = 'rate' | 'count' | 'bytes';
export type ConnectionsScope = 'external' | 'all';

export interface ToastItem {
  id: number;
  message: string;
  kind: 'ok' | 'error';
}

export interface ConnectionsFilters {
  view: ConnectionsView;
  paused: boolean;
  ip: string;
  proto: string;
  state: string;
  q: string;
  groupBy: ConnectionsGroupBy;
  weight: ConnectionsWeight;
  scope: ConnectionsScope;
  focusedId: string | null;
}

export interface OpenConnectionsOpts {
  ip?: string;
  q?: string;
  view?: ConnectionsView;
  reset?: boolean;
}

interface NetdashState {
  activeTab: ActiveTab;
  selectedWanName: string | null;
  chartRange: ChartRange;

  clientsTab: ClientsTab;
  clientsTrafficMode: ClientTrafficMode;
  clientsBand: ClientBandFilter;
  clientsSortBy: ClientSortKey;
  clientsQuery: string;
  clientsExpanded: boolean;

  conn: ConnectionsFilters;
  totalConnectionsBadge: number | null;

  drawerClientMac: string | null;
  settingsOpen: boolean;
  rebootOpen: boolean;

  fastPollRemaining: number;
  historySeries: HistorySample[];
  toasts: ToastItem[];

  setActiveTab: (tab: ActiveTab, connOpts?: OpenConnectionsOpts) => void;
  setSelectedWanName: (name: string | null) => void;
  setChartRange: (range: ChartRange) => void;

  setClientsTab: (tab: ClientsTab) => void;
  setClientsTrafficMode: (mode: ClientTrafficMode) => void;
  setClientsBand: (band: ClientBandFilter) => void;
  setClientsSortBy: (sortBy: ClientSortKey) => void;
  setClientsQuery: (q: string) => void;
  toggleClientsExpanded: () => void;

  setConnFilter: <K extends keyof ConnectionsFilters>(key: K, value: ConnectionsFilters[K]) => void;
  patchConnFilters: (patch: Partial<ConnectionsFilters>) => void;
  clearConnFilters: () => void;
  setTotalConnectionsBadge: (count: number) => void;

  openClientDrawer: (mac: string) => void;
  closeClientDrawer: () => void;
  setSettingsOpen: (open: boolean) => void;
  setRebootOpen: (open: boolean) => void;

  startFastPoll: (cycles?: number) => void;
  decrementFastPoll: () => void;
  stopFastPoll: () => void;

  setHistorySeries: (samples: HistorySample[]) => void;

  pushToast: (message: string, kind?: 'ok' | 'error') => void;
  dismissToast: (id: number) => void;
  resetForTests: () => void;
}

let toastSeq = 0;
let lastToastRaw = '';
const toastTimers = new Map<number, ReturnType<typeof setTimeout>>();

const initialConn = (): ConnectionsFilters => ({
  view: 'graph',
  paused: false,
  ip: '',
  proto: '',
  state: '',
  q: '',
  groupBy: 'ip',
  weight: 'rate',
  scope: 'external',
  focusedId: null
});

export const useNetdashStore = create<NetdashState>((set, get) => ({
  activeTab: 'overview',
  selectedWanName: null,
  chartRange: '15m',

  clientsTab: 'online',
  clientsTrafficMode: 'today',
  clientsBand: 'all',
  clientsSortBy: 'rate',
  clientsQuery: '',
  clientsExpanded: false,

  conn: initialConn(),
  totalConnectionsBadge: null,

  drawerClientMac: null,
  settingsOpen: false,
  rebootOpen: false,

  fastPollRemaining: 0,
  historySeries: [],
  toasts: [],

  setActiveTab: (tab, connOpts) =>
    set((state) => {
      const shouldResetScroll =
        state.activeTab !== tab &&
        typeof window !== 'undefined' &&
        typeof window.scrollTo === 'function' &&
        (window.scrollY || 0) > 80;
      if (shouldResetScroll) {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
      if (tab === 'overview') return { activeTab: 'overview' };
      if (tab === 'clients') return { activeTab: 'clients' };
      const nextConn = { ...state.conn, paused: false };
      if (connOpts) {
        if (connOpts.reset) {
          nextConn.proto = '';
          nextConn.state = '';
        }
        if ('ip' in connOpts) nextConn.ip = connOpts.ip || '';
        if ('q' in connOpts) nextConn.q = connOpts.q || '';
        if ('view' in connOpts && connOpts.view) nextConn.view = connOpts.view;
        nextConn.focusedId = null;
      }
      return { activeTab: 'connections', conn: nextConn };
    }),

  setSelectedWanName: (name) => set({ selectedWanName: name }),
  setChartRange: (range) => set({ chartRange: range }),

  setClientsTab: (tab) => set({ clientsTab: tab, clientsExpanded: false }),
  setClientsTrafficMode: (mode) => set({ clientsTrafficMode: mode }),
  setClientsBand: (band) => set({ clientsBand: band }),
  setClientsSortBy: (sortBy) => set({ clientsSortBy: sortBy }),
  setClientsQuery: (q) => set({ clientsQuery: q }),
  toggleClientsExpanded: () => set((s) => ({ clientsExpanded: !s.clientsExpanded })),

  setConnFilter: (key, value) =>
    set((s) => ({
      conn: { ...s.conn, [key]: value }
    })),

  patchConnFilters: (patch) =>
    set((s) => ({
      conn: { ...s.conn, ...patch }
    })),

  clearConnFilters: () =>
    set((s) => ({
      conn: { ...s.conn, ip: '', proto: '', state: '', q: '', focusedId: null }
    })),

  setTotalConnectionsBadge: (count) =>
    set((s) => (s.totalConnectionsBadge === count ? s : { totalConnectionsBadge: count })),

  openClientDrawer: (mac) => set({ drawerClientMac: mac }),
  closeClientDrawer: () => set({ drawerClientMac: null }),
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setRebootOpen: (open) => set({ rebootOpen: open }),

  startFastPoll: (cycles = 8) => set({ fastPollRemaining: cycles }),
  decrementFastPoll: () => set((s) => ({ fastPollRemaining: Math.max(0, s.fastPollRemaining - 1) })),
  stopFastPoll: () => set({ fastPollRemaining: 0 }),

  setHistorySeries: (samples) => set({ historySeries: samples }),

  pushToast: (message, kind = 'ok') => {
    const id = ++toastSeq;
    let displayMsg = String(message || '');
    if (displayMsg === lastToastRaw) displayMsg += '\u00A0';
    lastToastRaw = displayMsg;

    set((s) => ({
      toasts: [...s.toasts.slice(-2), { id, message: displayMsg, kind }]
    }));

    const timer = setTimeout(() => {
      toastTimers.delete(id);
      get().dismissToast(id);
    }, 2600);
    toastTimers.set(id, timer);
  },

  dismissToast: (id) => {
    const timer = toastTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimers.delete(id);
    }
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },

  resetForTests: () => {
    toastTimers.forEach((t) => clearTimeout(t));
    toastTimers.clear();
    lastToastRaw = '';
    set({
      activeTab: 'overview',
      selectedWanName: null,
      chartRange: '15m',
      clientsTab: 'online',
      clientsTrafficMode: 'today',
      clientsBand: 'all',
      clientsSortBy: 'rate',
      clientsQuery: '',
      clientsExpanded: false,
      conn: initialConn(),
      totalConnectionsBadge: null,
      drawerClientMac: null,
      settingsOpen: false,
      rebootOpen: false,
      fastPollRemaining: 0,
      historySeries: [],
      toasts: []
    });
  }
}));
