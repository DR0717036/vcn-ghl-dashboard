// Monotone cubic interpolation through a list of points (no overshoot), the
// curve the weekly report's charts, the rep weekly chart and the admin Team
// pace chart draw across their bar tops. Pure function, safe on the client.

export function smoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length < 2) return "";
  const k = pts.length;
  const dx = pts.slice(1).map((p, i) => p.x - pts[i].x);
  const slope = pts.slice(1).map((p, i) => (p.y - pts[i].y) / (dx[i] || 1));
  const m: number[] = new Array(k).fill(0);
  m[0] = slope[0];
  m[k - 1] = slope[k - 2];
  for (let i = 1; i < k - 1; i++) m[i] = slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2;
  for (let i = 0; i < k - 1; i++) {
    if (slope[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / slope[i];
    const b = m[i + 1] / slope[i];
    const t = a * a + b * b;
    if (t > 9) {
      const tau = 3 / Math.sqrt(t);
      m[i] = tau * a * slope[i];
      m[i + 1] = tau * b * slope[i];
    }
  }
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < k - 1; i++) {
    const third = dx[i] / 3;
    d += ` C${(pts[i].x + third).toFixed(1)},${(pts[i].y + m[i] * third).toFixed(1)} ${(pts[i + 1].x - third).toFixed(1)},${(pts[i + 1].y - m[i + 1] * third).toFixed(1)} ${pts[i + 1].x.toFixed(1)},${pts[i + 1].y.toFixed(1)}`;
  }
  return d;
}
