export interface ChartPoint {
  x: number;
  y: number;
}

export function niceMax(rawMax: number, minFloor = 1000): number {
  const v = Math.max(Number(rawMax) || 0, minFloor);
  const exp = Math.floor(Math.log10(v));
  const pow = Math.pow(10, exp);
  const norm = v / pow;
  let step: number;
  if (norm <= 1) step = 1;
  else if (norm <= 1.2) step = 1.2;
  else if (norm <= 2) step = 2;
  else if (norm <= 3) step = 3;
  else if (norm <= 4) step = 4;
  else if (norm <= 6) step = 6;
  else if (norm <= 8) step = 8;
  else step = 10;
  return step * pow;
}

export function buildSmoothPath(points: ChartPoint[], yTop: number, yBottom: number): string {
  if (!points || !points.length) return '';
  if (points.length === 1) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  }

  const clampY = (y: number) => Math.max(yTop, Math.min(yBottom, y));
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i > 0 ? i - 1 : i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2 < points.length ? i + 2 : i + 1];

    const dx = p2.x - p1.x;
    const cp1x = p1.x + dx / 3;
    const cp2x = p2.x - dx / 3;
    const cp1y = clampY(p1.y + (p2.y - p0.y) / 6);
    const cp2y = clampY(p2.y - (p3.y - p1.y) / 6);

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export function buildAreaPath(
  linePath: string,
  points: ChartPoint[],
  baselineY: number
): string {
  if (!linePath || !points || points.length < 2) return '';
  const first = points[0];
  const last = points[points.length - 1];
  return `${linePath} L ${last.x.toFixed(1)} ${baselineY.toFixed(1)} L ${first.x.toFixed(1)} ${baselineY.toFixed(1)} Z`;
}
