import type { FlowGraphData, FlowGraphLeftNode, FlowGraphLink, FlowGraphRightNode } from '@/types/api';
import { formatRate } from './format';

export const MAX_ANIMATED_FLOWS = 6;
export const MAX_EDGE_PILLS = 6;

export type EdgeTone = 'down' | 'up' | 'connecting' | 'closing' | 'idle';

export function calcEdgeWidth(
  link: Pick<FlowGraphLink, 'bytes' | 'count' | 'bps'>,
  maxMetric: number,
  weight: string
): number {
  const v = weight === 'bytes' ? link.bytes || 0 : weight === 'count' ? link.count || 0 : link.bps || 0;
  if (!maxMetric || v <= 0) return 1.5;
  const norm = Math.log10(1 + v) / Math.log10(1 + maxMetric);
  return Math.max(1.5, Math.min(7, 1.5 + norm * 5.5));
}

export function edgeTone(link: Pick<FlowGraphLink, 'direction' | 'state'>): EdgeTone {
  if (link.direction === 'down') return 'down';
  if (link.direction === 'up') return 'up';
  if (link.state === 'connecting') return 'connecting';
  if (link.state === 'closing') return 'closing';
  return 'idle';
}

export function bezierPoint(x1: number, y1: number, cx: number, x2: number, y2: number, t: number) {
  const u = 1 - t;
  const u2 = u * u;
  const t2 = t * t;
  return {
    x: u2 * u * x1 + 3 * u2 * t * cx + 3 * u * t2 * cx + t2 * t * x2,
    y: u2 * u * y1 + 3 * u2 * t * y1 + 3 * u * t2 * y2 + t2 * t * y2
  };
}

export interface PositionedLeftNode {
  x: number;
  y: number;
  cy: number;
  node: FlowGraphLeftNode;
  dimmed: boolean;
  active: boolean;
  barTone: 'down' | 'up' | 'idle';
  sub: string;
}

export interface PositionedRightNode {
  x: number;
  y: number;
  cy: number;
  node: FlowGraphRightNode;
  dimmed: boolean;
  active: boolean;
  barTone: 'fakeip' | 'down' | 'up' | 'idle';
  sub: string;
}

export interface PositionedEdge {
  link: FlowGraphLink;
  sourceNode: FlowGraphLeftNode;
  targetNode: FlowGraphRightNode;
  d: string;
  tone: EdgeTone;
  strokeWidth: number;
  dimmed: boolean;
  animated: boolean;
}

export interface EdgePill {
  id: string;
  x: number;
  y: number;
  w: number;
  text: string;
  tone: EdgeTone;
}

export interface FlowGraphLayout {
  width: number;
  height: number;
  nodeW: number;
  nodeH: number;
  leftNodes: PositionedLeftNode[];
  rightNodes: PositionedRightNode[];
  edges: PositionedEdge[];
  pills: EdgePill[];
}

export function truncLabel(s: string | undefined, maxLen: number): string {
  const str = String(s || '');
  return str.length > maxLen ? `${str.slice(0, maxLen - 1)}…` : str;
}

export function computeFlowGraphLayout(
  graph: FlowGraphData | null | undefined,
  focusedId: string | null
): FlowGraphLayout | null {
  const left = graph?.left || [];
  const right = graph?.right || [];
  const links = graph?.links || [];
  if (!left.length || !right.length) return null;

  const weight = graph?.meta?.weight || 'count';
  const width = 1140;
  const nodeW = 276;
  const nodeH = 44;
  const gapY = 8;
  const padX = 12;
  const padY = 22;
  const leftX = padX;
  const rightX = width - padX - nodeW;
  const rowCount = Math.max(left.length, right.length);
  const height = Math.max(200, padY * 2 + rowCount * nodeH + Math.max(0, rowCount - 1) * gapY);

  const leftPos = new Map<string, { x: number; y: number; cy: number; node: FlowGraphLeftNode }>();
  const leftSpan = left.length * nodeH + Math.max(0, left.length - 1) * gapY;
  const leftStart = padY + Math.max(0, (height - padY * 2 - leftSpan) / 2);
  left.forEach((node, i) => {
    const y = leftStart + i * (nodeH + gapY);
    leftPos.set(node.id, { x: leftX, y, cy: y + nodeH / 2, node });
  });

  const rightPos = new Map<string, { x: number; y: number; cy: number; node: FlowGraphRightNode }>();
  const rightSpan = right.length * nodeH + Math.max(0, right.length - 1) * gapY;
  const rightStart = padY + Math.max(0, (height - padY * 2 - rightSpan) / 2);
  right.forEach((node, i) => {
    const y = rightStart + i * (nodeH + gapY);
    rightPos.set(node.id, { x: rightX, y, cy: y + nodeH / 2, node });
  });

  let maxMetric = 0;
  for (const lk of links) {
    const v = weight === 'bytes' ? lk.bytes || 0 : weight === 'count' ? lk.count || 0 : lk.bps || 0;
    if (v > maxMetric) maxMetric = v;
  }

  let connectedNodes: Set<string> | null = null;
  if (focusedId) {
    connectedNodes = new Set<string>([focusedId]);
    for (const lk of links) {
      if (lk.source === focusedId) connectedNodes.add(lk.target);
      if (lk.target === focusedId) connectedNodes.add(lk.source);
    }
  }

  const visibleLinks = links.filter((lk) => leftPos.has(lk.source) && rightPos.has(lk.target));
  const nonDimLinks = visibleLinks.filter(
    (lk) => !(connectedNodes && !(lk.source === focusedId || lk.target === focusedId))
  );

  const animatedIds = new Set(
    nonDimLinks
      .filter((lk) => (lk.bps || 0) >= 128)
      .sort((a, b) => (b.bps || 0) - (a.bps || 0))
      .slice(0, MAX_ANIMATED_FLOWS)
      .map((lk) => lk.id)
  );

  const labelCandidates = nonDimLinks
    .filter((lk) => (lk.bps || 0) >= 1024 || lk.state === 'connecting')
    .sort((a, b) => {
      const ab = a.bps || 0;
      const bb = b.bps || 0;
      if (bb !== ab) return bb - ab;
      return (b.connecting || 0) - (a.connecting || 0);
    })
    .slice(0, MAX_EDGE_PILLS);

  const paintLinks = visibleLinks.slice().sort((a, b) => {
    const ad = connectedNodes && !(a.source === focusedId || a.target === focusedId) ? 0 : 1;
    const bd = connectedNodes && !(b.source === focusedId || b.target === focusedId) ? 0 : 1;
    if (ad !== bd) return ad - bd;
    const ap = (a.bps || 0) >= 128 ? 3 : a.state === 'connecting' ? 2 : 1;
    const bp = (b.bps || 0) >= 128 ? 3 : b.state === 'connecting' ? 2 : 1;
    if (ap !== bp) return ap - bp;
    return (a.bps || 0) - (b.bps || 0);
  });

  const edges: PositionedEdge[] = paintLinks.map((lk) => {
    const s = leftPos.get(lk.source)!;
    const t = rightPos.get(lk.target)!;
    const x1 = leftX + nodeW;
    const y1 = s.cy;
    const x2 = rightX;
    const y2 = t.cy;
    const cx = (x1 + x2) / 2;
    const d = `M ${x1} ${y1.toFixed(1)} C ${cx.toFixed(1)} ${y1.toFixed(1)}, ${cx.toFixed(1)} ${y2.toFixed(1)}, ${x2} ${y2.toFixed(1)}`;
    const dimmed = !!(connectedNodes && !(lk.source === focusedId || lk.target === focusedId));
    return {
      link: lk,
      sourceNode: s.node,
      targetNode: t.node,
      d,
      tone: edgeTone(lk),
      strokeWidth: calcEdgeWidth(lk, maxMetric, weight),
      dimmed,
      animated: animatedIds.has(lk.id) && !dimmed
    };
  });

  const pills: EdgePill[] = [];
  const minPillY = padY + 12;
  const maxPillY = height - padY - 12;
  const candidateTs = [0.5, 0.36, 0.64];

  for (const lk of labelCandidates) {
    const s = leftPos.get(lk.source)!;
    const t = rightPos.get(lk.target)!;
    const x1 = leftX + nodeW;
    const y1 = s.cy;
    const x2 = rightX;
    const y2 = t.cy;
    const cx = (x1 + x2) / 2;

    const pillText =
      (lk.bps || 0) >= 1024
        ? `${lk.direction === 'up' ? '↑ ' : '↓ '}${formatRate(lk.direction === 'up' ? lk.tx_bps : lk.rx_bps)}`
        : `连接中 ×${lk.connecting || 1}`;
    const pw = Math.max(74, pillText.length * 7.2 + 16);

    let chosen: { x: number; y: number; w: number } | null = null;
    for (const ct of candidateTs) {
      const pt = bezierPoint(x1, y1, cx, x2, y2, ct);
      const py = Math.max(minPillY, Math.min(maxPillY, pt.y));
      const px = pt.x;
      const collides = pills.some((p) => Math.abs(p.y - py) < 23 && Math.abs(p.x - px) < pw / 2 + p.w / 2 + 8);
      if (!collides) {
        chosen = { x: px, y: py, w: pw };
        break;
      }
    }
    if (chosen) {
      pills.push({ id: lk.id, x: chosen.x, y: chosen.y, w: chosen.w, text: pillText, tone: edgeTone(lk) });
    }
  }

  const leftNodes: PositionedLeftNode[] = left.map((n) => {
    const p = leftPos.get(n.id)!;
    const barTone =
      n.rx_bps > n.tx_bps && n.bps >= 128 ? 'down' : n.tx_bps > 0 && n.bps >= 128 ? 'up' : 'idle';
    const sub = [n.ip, `${n.count} 条`, n.bps >= 128 ? formatRate(n.bps) : null].filter(Boolean).join(' · ');
    return {
      ...p,
      dimmed: !!(connectedNodes && !connectedNodes.has(n.id)),
      active: focusedId === n.id,
      barTone,
      sub
    };
  });

  const rightNodes: PositionedRightNode[] = right.map((n) => {
    const p = rightPos.get(n.id)!;
    const barTone = n.fake_ip
      ? 'fakeip'
      : n.rx_bps >= n.tx_bps && n.bps >= 128
        ? 'down'
        : n.tx_bps > 0 && n.bps >= 128
          ? 'up'
          : 'idle';
    const svc = n.services?.[0]?.label || '';
    const sub = [n.fake_ip ? 'Fake-IP' : svc, `${n.count} 条`, `${n.devices} 台`, n.bps >= 128 ? formatRate(n.bps) : null]
      .filter(Boolean)
      .join(' · ');
    return {
      ...p,
      dimmed: !!(connectedNodes && !connectedNodes.has(n.id)),
      active: focusedId === n.id,
      barTone,
      sub
    };
  });

  return { width, height, nodeW, nodeH, leftNodes, rightNodes, edges, pills };
}
