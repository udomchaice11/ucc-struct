import type { MatResult, PileCapResult } from '@udomstr/solver';
import { fmt } from '../lib/format';

const ratioColor = (r: number) => (r > 1 ? '#d93a3a' : r > 0.9 ? '#e2a52b' : '#2f9e63');

/** Pile cap plan: cap, column, piles with their service loads (colour = load / allowable). */
export function PileCapPlan({ r }: { r: PileCapResult }) {
  const pad = 0.5;
  const W = r.Bx + 2 * pad, H = r.By + 2 * pad;
  const sx = (x: number) => x + W / 2, sy = (y: number) => H / 2 - y;
  const fs = Math.max(W, H) / 26;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', maxHeight: 360 }} role="img" aria-label="แปลนฐานรากเสาเข็ม">
      <rect x={sx(-r.Bx / 2)} y={sy(r.By / 2)} width={r.Bx} height={r.By} fill="var(--bg2)" stroke="var(--ink)" strokeWidth={fs * 0.08} />
      <rect x={sx(-r.input.cx / 2)} y={sy(r.input.cy / 2)} width={r.input.cx} height={r.input.cy} fill="var(--ink)" opacity={0.75} />
      <rect x={sx(-r.input.cx / 2 - r.d / 2)} y={sy(r.input.cy / 2 + r.d / 2)} width={r.input.cx + r.d} height={r.input.cy + r.d} fill="none" stroke="var(--acc)" strokeDasharray={`${fs * 0.3} ${fs * 0.2}`} strokeWidth={fs * 0.06} />
      {r.piles.map((p, k) => (
        <g key={k}>
          <circle cx={sx(p.x)} cy={sy(p.y)} r={r.input.D / 2} fill={ratioColor(p.R / r.input.Pa)} opacity={0.85} />
          <text x={sx(p.x)} y={sy(p.y) + r.input.D / 2 + fs * 1.1} fontSize={fs} textAnchor="middle" fill="var(--ink)">{fmt(p.R, 0)} kN</text>
        </g>
      ))}
      <text x={sx(0)} y={sy(r.By / 2) - fs * 0.4} fontSize={fs} textAnchor="middle" fill="var(--mute)">{fmt(r.Bx, 2)} m</text>
      <text x={sx(r.Bx / 2) + fs * 0.4} y={sy(0)} fontSize={fs} fill="var(--mute)" transform={`rotate(90 ${sx(r.Bx / 2) + fs * 0.4} ${sy(0)})`} textAnchor="middle">{fmt(r.By, 2)} m</text>
    </svg>
  );
}

/** Mat plan: soil pressure shading from the corner pressures, columns coloured by punching ratio. */
export function MatPlan({ r }: { r: MatResult }) {
  const { Lx, Ly } = r.input;
  const pad = Math.max(Lx, Ly) * 0.1;
  const W = Lx + 2 * pad, H = Ly + 2 * pad;
  const sx = (x: number) => x + pad, sy = (y: number) => Ly - y + pad;
  const fs = Math.max(W, H) / 40;
  const q = (k: number) => r.q[k].q;
  const shade = (v: number) => `color-mix(in srgb, #2f7fe0 ${Math.round(8 + 40 * Math.max(0, Math.min(1, v / Math.max(r.input.qa, 1))))}%, transparent)`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', maxHeight: 420 }} role="img" aria-label="แปลนฐานรากแผ่">
      <defs>
        <linearGradient id="mat-x0" x1="0" x2="0" y1="1" y2="0"><stop offset="0" stopColor={shade(q(0))} /><stop offset="1" stopColor={shade(q(2))} /></linearGradient>
        <linearGradient id="mat-x1" x1="0" x2="0" y1="1" y2="0"><stop offset="0" stopColor={shade(q(1))} /><stop offset="1" stopColor={shade(q(3))} /></linearGradient>
      </defs>
      <rect x={sx(0)} y={sy(Ly)} width={Lx / 2} height={Ly} fill="url(#mat-x0)" />
      <rect x={sx(Lx / 2)} y={sy(Ly)} width={Lx / 2} height={Ly} fill="url(#mat-x1)" />
      <rect x={sx(0)} y={sy(Ly)} width={Lx} height={Ly} fill="none" stroke="var(--ink)" strokeWidth={fs * 0.1} />
      {r.input.columns.map((c) => {
        const p = r.punch.find((x) => x.id === c.id)!;
        return (
          <g key={c.id}>
            <rect x={sx(c.x) - c.c / 2} y={sy(c.y) - c.c / 2} width={c.c} height={c.c} fill={ratioColor(p.Vu / p.phiVc)} />
            <text x={sx(c.x)} y={sy(c.y) - c.c / 2 - fs * 0.4} fontSize={fs} textAnchor="middle" fill="var(--ink)">{c.id} {fmt(c.P, 0)}</text>
          </g>
        );
      })}
      {r.q.map((v, k) => <text key={v.corner} x={sx(k % 2 ? Lx : 0)} y={sy(k < 2 ? 0 : Ly) + (k < 2 ? fs * 1.6 : -fs * 0.9)} fontSize={fs} textAnchor={k % 2 ? 'end' : 'start'} fill="var(--mute)">q {fmt(v.q, 0)} kPa</text>)}
    </svg>
  );
}
