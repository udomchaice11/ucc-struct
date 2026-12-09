// Perceptual heat scale used for result colouring: deep blue → cyan → green → yellow → red
const STOPS: [number, [number, number, number]][] = [
  [0, [0.16, 0.29, 0.84]],
  [0.25, [0.18, 0.7, 1.0]],
  [0.5, [0.22, 0.89, 0.65]],
  [0.75, [0.97, 0.82, 0.27]],
  [1, [1.0, 0.35, 0.24]],
];

export function heat(t: number): [number, number, number] {
  const x = Math.min(1, Math.max(0, t));
  for (let i = 1; i < STOPS.length; i++) {
    const [t1, c1] = STOPS[i];
    const [t0, c0] = STOPS[i - 1];
    if (x <= t1) {
      const f = (x - t0) / (t1 - t0);
      return [c0[0] + (c1[0] - c0[0]) * f, c0[1] + (c1[1] - c0[1]) * f, c0[2] + (c1[2] - c0[2]) * f];
    }
  }
  return STOPS[STOPS.length - 1][1];
}

export const HEAT_CSS = 'linear-gradient(90deg, #294bd6, #2eb3ff, #38e3a6, #f7d145, #ff593d)';

export function hex(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Design ratio colours: green (≤ 0.7) → teal → amber (0.9–1.0) → red (> 1.0). */
export function ratioColor(r: number): [number, number, number] {
  if (r > 1.0001) return hex('#e0435a');
  if (r > 0.9) return hex('#e2a52b');
  if (r > 0.7) return hex('#2fa3a0');
  return hex('#2f9e63');
}
export const RATIO_CSS = 'linear-gradient(90deg, #2f9e63 0 70%, #2fa3a0 70% 90%, #e2a52b 90% 100%)';
