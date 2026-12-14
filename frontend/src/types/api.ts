export interface NetdashUrls {
  wireless?: string;
  network?: string;
  dhcp?: string;
  firewall?: string;
}

export interface BoardInfo {
  model?: string;
  release?: string;
}

export interface PublicIpInfo {
  ip?: string | null;
  location?: string | null;
  detail?: string | null;
  source?: string | null;
  method?: string | null;
  time?: number | null;
  wan_ip?: string | null;
  device?: string | null;
  error?: string | null;
}

export interface RatePair {
  rx: number | null;
  tx: number | null;
}

export interface ByteCounters {
  rx: number;
  tx: number;
}

export interface WanInfo {
  name: string;
  label?: string;
  role?: 'wan' | 'lan' | string;
  bypass?: boolean;
  up?: boolean | null;
  device?: string | null;
  phys_device?: string | null;
  proto?: string | null;
  metric?: number | null;
  uptime?: number | null;
  ip?: string | null;
  gateway?: string | null;
  gateway_latency_ms?: number | null;
  dns?: string[];
  ipv6?: string | null;
  ipv6_addr?: string | null;
  ipv6_prefix?: string | null;
  counters?: ByteCounters | null;
  rate?: RatePair | null;
  public_ip?: PublicIpInfo | null;
  online_count?: number;
  total_count?: number;
  multi?: boolean;
  devices?: string[];
}

export interface ConnectionsSummary {
  count?: number | null;
  max?: number | null;
}

export interface TrafficStats {
  dates?: string[];
  daily?: [number, number][];
  hourly?: [number, number][];
  current_hour?: number;
}

export interface ClientWirelessInfo {
  band?: string | null;
  ssid?: string | null;
  signal?: number | null;
  noise?: number | null;
  wifi_gen?: string | null;
  mhz?: number | null;
  nss?: number | null;
  rx_rate?: number | null;
  tx_rate?: number | null;
  connected_time?: number | null;
}

export interface ClientRecord {
  mac: string;
  name?: string;
  hostname?: string | null;
  custom_name?: string | null;
  icon?: string | null;
  custom_access?: string | null;
  ip?: string | null;
  ipv6?: string | null;
  device?: string | null;
  state?: string | null;
  online?: boolean;
  last_seen?: number | null;
  access?: string | null;
  signal?: number | null;
  wireless?: ClientWirelessInfo | null;
  dhcp_expires?: number | null;
  dhcp_static?: boolean;
  conns?: number;
}

export interface AccountingRateEntry {
  rx?: number | null;
  tx?: number | null;
  h?: [number, number][];
}

export interface AccountingData {
  available?: boolean;
  source?: string | null;
  period?: string | null;
  interval?: number;
  updated?: number | null;
  totals?: Record<string, ByteCounters>;
  today?: Record<string, ByteCounters>;
  daily?: {
    dates?: string[];
    by_mac?: Record<string, [number, number][]>;
  };
  rates?: Record<string, AccountingRateEntry>;
}

export interface MemoryInfo {
  total?: number;
  free?: number;
  buffered?: number;
  cached?: number;
  available?: number;
}

export interface StorageInfo {
  total?: number;
  avail?: number;
  used?: number;
  btotal?: number;
  bavail?: number;
  frsize?: number;
}

export interface TemperaturesInfo {
  cpu?: number | null;
  wifi?: number | null;
}

export interface FeaturesInfo {
  offload?: {
    enabled?: boolean;
    mode?: string;
    label?: string;
  };
  congestion?: {
    enabled?: boolean;
    algo?: string | null;
    label?: string;
  };
  fullcone?: {
    enabled?: boolean;
    label?: string;
  };
}

export interface RadioInfo {
  device: string;
  ssid?: string | null;
  band?: string | null;
  channel?: number | null;
  htmode?: string | null;
  encryption?: string | null;
  clients?: number;
}

export interface EthPortInfo {
  name: string;
  label: string;
  role?: 'wan' | 'lan' | string;
  media?: 'rj45' | 'sfp' | string;
  up?: boolean;
  speed?: number | null;
  duplex?: string | null;
}

export interface UsbPortInfo {
  label: string;
  up?: boolean;
  usb_gen?: string | null;
  product?: string | null;
}

export interface SettingsInterfaceOption {
  name: string;
  up: boolean;
  proto?: string | null;
  device?: string | null;
}

export interface NetdashSettings {
  brand_title?: string;
  wan?: string;
  wifi_query?: string;
  collector?: boolean;
  interval?: number;
  history_minutes?: number;
  temp_layout?: 'grid' | 'stack';
  domestic_ip_auto?: boolean;
  domestic_ip_urls?: string[];
  overseas_ip_enabled?: boolean;
  overseas_ip_url?: string;
  interfaces?: SettingsInterfaceOption[];
}

export type RawHistorySample =
  | [number, number | null, number | null]
  | {
      time: number;
      rx?: number | null;
      tx?: number | null;
    };

export interface HistorySample {
  time: number;
  rx: number | null;
  tx: number | null;
}

export interface SnapshotResponse {
  version?: string;
  time?: number;
  uptime?: number;
  board?: BoardInfo;
  wan?: WanInfo;
  wans?: WanInfo[];
  public_ip?: PublicIpInfo | null;
  public_ip_running?: boolean;
  counters?: ByteCounters | null;
  latest_rate?: RatePair | null;
  connections?: ConnectionsSummary;
  traffic_stats?: TrafficStats;
  clients?: ClientRecord[];
  offline_clients?: ClientRecord[];
  accounting?: AccountingData;
  collector?: {
    running?: boolean;
    interval?: number | null;
    updated?: number | null;
    samples?: number;
  };
  cpu?: number[];
  cpu_cores?: number | null;
  cpu_freq_mhz?: number | null;
  cpu_percent?: number | null;
  memory?: MemoryInfo | null;
  storage?: StorageInfo | null;
  temperatures?: TemperaturesInfo | null;
  features?: FeaturesInfo | null;
  radios?: RadioInfo[];
  ports?: EthPortInfo[];
  usb_ports?: UsbPortInfo[];
  settings?: NetdashSettings;
  history?: {
    interval?: number;
    wan?: RawHistorySample[];
    devices?: Record<string, unknown>;
  };
}

export interface ConnectionDevicePill {
  id?: string;
  mac?: string | null;
  ip?: string | null;
  name?: string | null;
  is_router?: boolean;
  count: number;
}

export interface FlowGraphLeftNode {
  id: string;
  name?: string;
  ip?: string;
  mac?: string;
  is_router?: boolean;
  count: number;
  bps: number;
  rx_bps: number;
  tx_bps: number;
}

export interface FlowGraphRightNode {
  id: string;
  label?: string;
  ip?: string;
  filter_q?: string;
  fake_ip?: boolean;
  count: number;
  devices: number;
  bps: number;
  rx_bps: number;
  tx_bps: number;
  services?: { label?: string }[];
}

export interface FlowGraphLink {
  id: string;
  source: string;
  target: string;
  count: number;
  bytes: number;
  bps: number;
  rx_bps: number;
  tx_bps: number;
  direction?: 'down' | 'up' | string;
  state?: 'established' | 'connecting' | 'closing' | string;
  connecting?: number;
}

export interface FlowGraphData {
  left?: FlowGraphLeftNode[];
  right?: FlowGraphRightNode[];
  links?: FlowGraphLink[];
  meta?: {
    weight?: 'rate' | 'count' | 'bytes' | string;
    hidden_targets?: number;
  };
}

export interface ConnectionItem {
  proto: string;
  state: string;
  state_group?: string;
  src: string;
  sport?: number | null;
  dst: string;
  dport?: number | null;
  device?: string | null;
  service?: string | null;
  bps: number;
  bytes: number;
  fake_ip?: boolean;
  offload?: boolean;
}

export interface ConnectionsQueryParams {
  ip?: string;
  proto?: string;
  state?: string;
  q?: string;
  limit?: number;
  group_by?: 'ip' | 'ip_port' | 'subnet';
  scope?: 'external' | 'all';
  weight?: 'rate' | 'count' | 'bytes';
  view?: 'graph' | 'list' | '';
}

export interface ConnectionsResponse {
  total?: number;
  max?: number;
  matched?: number;
  tcp?: number;
  tcp_established?: number;
  tcp_closing?: number;
  udp?: number;
  udp_assured?: number;
  other?: number;
  fake_ip_count?: number;
  devices?: ConnectionDevicePill[];
  graph?: FlowGraphData;
  items?: ConnectionItem[];
}

export interface StaticIpBinding {
  bound: boolean;
  ip?: string;
  name?: string;
}

export interface StaticIpGetResponse {
  ok?: boolean;
  error?: string;
  binding?: StaticIpBinding;
  suggested_ip?: string;
  lan_subnet?: string;
}

export interface GenericRpcResponse {
  ok?: boolean;
  error?: string;
  devices_imported?: number;
  backup?: Record<string, unknown>;
}

export interface SettingsSavePayload {
  wan: string;
  brand_title: string;
  temp_layout: 'grid' | 'stack';
  domestic_ip_auto: boolean;
  overseas_ip_enabled: boolean;
  overseas_ip_url: string;
}

export interface StaticIpSavePayload {
  mac: string;
  action: 'save' | 'delete';
  ip?: string;
  name?: string;
}

export interface NetdashApi {
  initialSnapshot?: SnapshotResponse | null;
  snapshot: (includeHistory: boolean) => Promise<SnapshotResponse | null>;
  publicIpRefresh: () => Promise<GenericRpcResponse>;
  connections: (opts: ConnectionsQueryParams) => Promise<ConnectionsResponse>;
  deviceSave: (mac: string, name: string, icon: string, access: string) => Promise<GenericRpcResponse>;
  staticIpGet: (mac: string) => Promise<StaticIpGetResponse>;
  staticIpSave: (opts: StaticIpSavePayload) => Promise<GenericRpcResponse>;
  settingsSave: (opts: SettingsSavePayload) => Promise<GenericRpcResponse>;
  configExport: () => Promise<GenericRpcResponse>;
  configImport: (payload: string | Record<string, unknown>) => Promise<GenericRpcResponse>;
  reboot: () => Promise<boolean>;
  urls?: NetdashUrls;
  fetchFn?: typeof fetch;
}
