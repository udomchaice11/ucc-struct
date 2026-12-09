import type { Bars, BeamDesign, ColumnDesign, FootingDesign, PMPoint } from '@udomstr/solver';
import { fmt } from '../lib/format';

const INK = 'var(--ink)';
const BAR = '#c2410c';
const CONC = 'color-mix(in srgb, var(--bg3) 70%, var(--panel-solid))';

function rowBars(n: number, d: number, x0: number, x1: number, y: number, k: number) {
  const out: JSX.Element[] = [];
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * i) / (n - 1);
    out.push(<circle key={`${y}-${i}`} cx={x} cy={y} r={(d / 2) * k} fill={BAR} />);
  }
  return out;
}

function layers(bars: Bars): number[] {
  if (bars.layers <= 1) return [bars.n];
  const first = Math.ceil(bars.n / 2);
  return [first, bars.n - first];
}

/** Beam cross-section at the support (top bars) and midspan (bottom bars). b, h in mm. */
export function BeamSection({ d, at = 'support', size = 170 }: { d: BeamDesign; at?: 'support' | 'mid' | 'i' | 'j'; size?: number }) {
  const pad = 26;
  const k = (size - 2 * pad) / Math.max(d.b, d.h);
  const W = d.b * k, H = d.h * k;
  const x0 = (size - W) / 2, y0 = pad;
  const cov = 40 * k, ds = (d.stirrup === 'RB9' ? 9 : 10) * k;
  const top = at === 'i' ? d.barsTopI : at === 'j' ? d.barsTopJ
    : at === 'support' ? (d.barsTopI.As >= d.barsTopJ.As ? d.barsTopI : d.barsTopJ)
    : { ...d.barsTopI, n: 2, label: `2-DB${d.barsTopI.d} ต่อเนื่อง`, layers: 1 };
  const bot = d.barsBot;
  const inner0 = x0 + cov + ds, inner1 = x0 + W - cov - ds;
  const items: JSX.Element[] = [];
  layers(top).forEach((n, li) => items.push(...rowBars(n, top.d, inner0 + (top.d / 2) * k, inner1 - (top.d / 2) * k, y0 + cov + ds + (top.d / 2) * k + li * (top.d + 25) * k, k)));
  layers(bot).forEach((n, li) => items.push(...rowBars(n, bot.d, inner0 + (bot.d / 2) * k, inner1 - (bot.d / 2) * k, y0 + H - cov - ds - (bot.d / 2) * k - li * (bot.d + 25) * k, k)));
  return (
    <svg viewBox={`0 0 ${size} ${size + 34}`} width="100%" style={{ maxWidth: size * 1.3 }} role="img" aria-label={`หน้าตัดคาน ${d.b}×${d.h} mm`}>
      <rect x={x0} y={y0} width={W} height={H} fill={CONC} stroke={INK} strokeWidth="1.2" />
      <rect x={x0 + cov} y={y0 + cov} width={W - 2 * cov} height={H - 2 * cov} rx={3} fill="none" stroke="var(--mute)" strokeWidth={Math.max(1, ds * 0.8)} />
      {items}
      <text x={size / 2} y={y0 - 8} textAnchor="middle" fontSize="11" fill="var(--mute)" fontFamily="var(--mono)">{d.b} × {d.h}</text>
      <text x={size / 2} y={y0 + H + 16} textAnchor="middle" fontSize="11" fill={INK} fontFamily="var(--mono)">{at === 'mid' ? `ล่าง ${bot.label}` : `บน ${top.label}`}</text>
      <text x={size / 2} y={y0 + H + 30} textAnchor="middle" fontSize="10.5" fill="var(--mute)" fontFamily="var(--mono)">{d.stirrup} @ {d.s} mm</text>
    </svg>
  );
}

/** Column cross-section with the bar layout used in the interaction check. b, h in mm. */
export function ColumnSection({ c, size = 170 }: { c: ColumnDesign; size?: number }) {
  const pad = 22;
  const k = (size - 2 * pad) / Math.max(c.b, c.h);
  const W = c.b * k, H = c.h * k;
  const x0 = (size - W) / 2, y0 = pad;
  const cov = 40 * k;
  const tie = (c.tie === 'RB9' ? 9 : 10) * k;
  const cc = cov + tie + (c.bars.d / 2) * k;
  const per = c.bars.n / 4 + 1;
  const pts: [number, number][] = [];
  for (let i = 0; i < per; i++) {
    const t = per === 1 ? 0 : i / (per - 1);
    pts.push([x0 + cc + (W - 2 * cc) * t, y0 + cc], [x0 + cc + (W - 2 * cc) * t, y0 + H - cc]);
  }
  for (let i = 1; i < per - 1; i++) {
    const t = i / (per - 1);
    pts.push([x0 + cc, y0 + cc + (H - 2 * cc) * t], [x0 + W - cc, y0 + cc + (H - 2 * cc) * t]);
  }
  return (
    <svg viewBox={`0 0 ${size} ${size + 34}`} width="100%" style={{ maxWidth: size * 1.3 }} role="img" aria-label={`หน้าตัดเสา ${c.b}×${c.h} mm ${c.bars.label}`}>
      <rect x={x0} y={y0} width={W} height={H} fill={CONC} stroke={INK} strokeWidth="1.2" />
      <rect x={x0 + cov} y={y0 + cov} width={W - 2 * cov} height={H - 2 * cov} rx={3} fill="none" stroke="var(--mute)" strokeWidth={Math.max(1, tie * 0.8)} />
      {pts.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={(c.bars.d / 2) * k} fill={BAR} />)}
      <text x={size / 2} y={y0 + H + 16} textAnchor="middle" fontSize="11" fill={INK} fontFamily="var(--mono)">{c.bars.label} · ρ {fmt(c.rho * 100, 2)}%</text>
      <text x={size / 2} y={y0 + H + 30} textAnchor="middle" fontSize="10.5" fill="var(--mute)" fontFamily="var(--mono)">{c.b}×{c.h} · {c.tie} @ {c.s} mm</text>
    </svg>
  );
}

/** P–M interaction diagram (both axes) with the governing demand point. */
export function PMChart({ c, width = 300, height = 230 }: { c: ColumnDesign; width?: number; height?: number }) {
  const all: PMPoint[] = [...c.curve3, ...c.curve2];
  if (!all.length) return null;
  const Mmax = Math.max(...all.map((p) => p.M), c.Mu3, c.Mu2, 1) * 1.1;
  const Pmax = Math.max(...all.map((p) => p.P), c.Pu, 1) * 1.08;
  const Pmin = Math.min(...all.map((p) => p.P), 0) * 1.08;
  const L = 56, R = 10, T = 12, B = 30;
  const X = (m: number) => L + (m / Mmax) * (width - L - R);
  const Y = (p: number) => T + ((Pmax - p) / (Pmax - Pmin)) * (height - T - B);
  const path = (pts: PMPoint[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.M).toFixed(1)},${Y(p.P).toFixed(1)}`).join(' ');
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => Pmin + (Pmax - Pmin) * t);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-label="แผนภาพปฏิสัมพันธ์ P-M ของเสา">
      {ticks.map((p) => <g key={p}><line x1={L} x2={width - R} y1={Y(p)} y2={Y(p)} stroke="var(--line)" /><text x={L - 6} y={Y(p) + 4} textAnchor="end" fontSize="10" fill="var(--dim)" fontFamily="var(--mono)">{fmt(p, 0)}</text></g>)}
      <line x1={L} x2={L} y1={T} y2={height - B} stroke="var(--line2)" />
      <line x1={L} x2={width - R} y1={Y(0)} y2={Y(0)} stroke="var(--line2)" />
      <path d={path(c.curve3)} fill="color-mix(in srgb, var(--acc) 10%, transparent)" stroke="var(--acc)" strokeWidth="1.8" />
      <path d={path(c.curve2)} fill="none" stroke="var(--general)" strokeWidth="1.4" strokeDasharray="5 3" />
      <circle cx={X(Math.max(c.Mu3, c.Mu2))} cy={Y(c.Pu)} r="4.5" fill={c.ratio <= 1 ? 'var(--ok)' : 'var(--bad)'} stroke="var(--panel-solid)" strokeWidth="1.5" />
      <text x={(L + width - R) / 2} y={height - 8} textAnchor="middle" fontSize="10.5" fill="var(--mute)">φMn (kN·m)</text>
      <text x={10} y={(T + height - B) / 2} fontSize="10.5" fill="var(--mute)" transform={`rotate(-90 10 ${(T + height - B) / 2})`} textAnchor="middle">φPn (kN)</text>
      <g fontSize="10" fontFamily="var(--mono)">
        <line x1={width - 110} x2={width - 94} y1={T + 6} y2={T + 6} stroke="var(--acc)" strokeWidth="1.8" /><text x={width - 90} y={T + 9} fill="var(--mute)">แกน 3</text>
        <line x1={width - 110} x2={width - 94} y1={T + 20} y2={T + 20} stroke="var(--general)" strokeWidth="1.4" strokeDasharray="5 3" /><text x={width - 90} y={T + 23} fill="var(--mute)">แกน 2</text>
      </g>
    </svg>
  );
}

/** Beam elevation: top bars over supports (L/3), bottom bars through, stirrup zones. */
export function BeamElevation({ d, width = 320 }: { d: BeamDesign; width?: number }) {
  const H = 70, pad = 14;
  const W = width - 2 * pad;
  const y0 = 18, yb = y0 + H;
  const L3 = W / 3.5;
  const st: JSX.Element[] = [];
  const n = 22;
  for (let i = 0; i <= n; i++) {
    const x = pad + (W * i) / n;
    const dense = i <= n / 4 || i >= (3 * n) / 4;
    if (dense || i % 2 === 0) st.push(<line key={i} x1={x} x2={x} y1={y0 + 5} y2={yb - 5} stroke="var(--mute)" strokeWidth="0.9" />);
  }
  return (
    <svg viewBox={`0 0 ${width} ${H + 46}`} width="100%" role="img" aria-label="รูปด้านคานและการเสริมเหล็ก">
      <rect x={pad} y={y0} width={W} height={H} fill={CONC} stroke={INK} />
      <rect x={pad - 10} y={y0} width={10} height={H + 26} fill="var(--line2)" />
      <rect x={pad + W} y={y0} width={10} height={H + 26} fill="var(--line2)" />
      {st}
      <line x1={pad} x2={pad + L3} y1={y0 + 7} y2={y0 + 7} stroke={BAR} strokeWidth="3" />
      <line x1={pad + W - L3} x2={pad + W} y1={y0 + 7} y2={y0 + 7} stroke={BAR} strokeWidth="3" />
      <line x1={pad} x2={pad + W} y1={y0 + 10} y2={y0 + 10} stroke={BAR} strokeWidth="1.6" opacity=".7" />
      <line x1={pad} x2={pad + W} y1={yb - 7} y2={yb - 7} stroke={BAR} strokeWidth="3" />
      <g fontSize="10" fontFamily="var(--mono)" fill={INK}>
        <text x={pad} y={y0 - 5}>{d.barsTopI.label}</text>
        <text x={pad + W} y={y0 - 5} textAnchor="end">{d.barsTopJ.label}</text>
        <text x={pad + W / 2} y={yb + 14} textAnchor="middle">ล่าง {d.barsBot.label} · {d.stirrup} @ {d.s}</text>
        <text x={pad + W / 2} y={yb + 28} textAnchor="middle" fill="var(--mute)">L = {fmt(d.L, 2)} m · เหล็กบนยื่น L/3 จากหน้าเสา</text>
      </g>
    </svg>
  );
}

/** Square isolated footing in plan with the bar mesh. */
export function FootingPlan({ f, size = 170 }: { f: FootingDesign; size?: number }) {
  const pad = 20;
  const W = size - 2 * pad;
  const lines: JSX.Element[] = [];
  for (let i = 1; i < 10; i++) {
    const t = pad + (W * i) / 10;
    lines.push(<line key={`a${i}`} x1={pad + 6} x2={pad + W - 6} y1={t} y2={t} stroke={BAR} strokeWidth="1.2" />);
    lines.push(<line key={`b${i}`} y1={pad + 6} y2={pad + W - 6} x1={t} x2={t} stroke={BAR} strokeWidth="1.2" opacity=".75" />);
  }
  const c = W * 0.18;
  return (
    <svg viewBox={`0 0 ${size} ${size + 30}`} width="100%" style={{ maxWidth: size * 1.3 }} role="img" aria-label={`ฐานราก ${f.B} m`}>
      <rect x={pad} y={pad} width={W} height={W} fill={CONC} stroke={INK} />
      {lines}
      <rect x={size / 2 - c / 2} y={pad + W / 2 - c / 2} width={c} height={c} fill="var(--ink)" opacity=".75" />
      <text x={size / 2} y={pad + W + 16} textAnchor="middle" fontSize="11" fontFamily="var(--mono)" fill={INK}>{fmt(f.B, 2)} × {fmt(f.B, 2)} × {fmt(f.h, 2)} m</text>
      <text x={size / 2} y={pad + W + 29} textAnchor="middle" fontSize="10" fontFamily="var(--mono)" fill="var(--mute)">{f.bars}</text>
    </svg>
  );
}
