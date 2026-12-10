import { UNIT_SYS, type UnitSys } from '../lib/units';
import type { BeamCheck } from '@udomstr/solver';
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
    : (d.barsTopI.As <= d.barsTopJ.As ? d.barsTopI : d.barsTopJ);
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
      <text x={size / 2} y={y0 + H + 16} textAnchor="middle" fontSize="11" fill={INK} fontFamily="var(--mono)">{`บน ${top.label}`}</text>
      <text x={size / 2} y={y0 + H + 30} textAnchor="middle" fontSize="10.5" fill="var(--mute)" fontFamily="var(--mono)">{`ล่าง ${bot.label}`}</text>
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
  const demand = c.critical;
  const Mmax = Math.max(...all.map((p) => p.M), demand?.M3 ?? 0, demand?.M2 ?? 0, 1) * 1.1;
  const Pmax = Math.max(...all.map((p) => p.P), demand?.Pu ?? 0, 1) * 1.08;
  const Pmin = Math.min(...all.map((p) => p.P), demand?.Pu ?? 0, 0) * 1.08;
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
      {demand && <g>
        <circle cx={X(demand.M2)} cy={Y(demand.Pu)} r="5.5" fill="var(--panel-solid)" stroke="var(--general)" strokeWidth="2"><title>แรงจากชุดคุมรอบแกน 2</title></circle>
        <circle cx={X(demand.M3)} cy={Y(demand.Pu)} r="3.5" fill="var(--acc)" stroke="var(--panel-solid)" strokeWidth="1"><title>แรงจากชุดคุมรอบแกน 3</title></circle>
      </g>}
      <text x={(L + width - R) / 2} y={height - 8} textAnchor="middle" fontSize="10.5" fill="var(--mute)">φMn (kN·m)</text>
      <text x={10} y={(T + height - B) / 2} fontSize="10.5" fill="var(--mute)" transform={`rotate(-90 10 ${(T + height - B) / 2})`} textAnchor="middle">φPn (kN)</text>
      <g fontSize="10" fontFamily="var(--mono)">
        <line x1={width - 110} x2={width - 94} y1={T + 6} y2={T + 6} stroke="var(--acc)" strokeWidth="1.8" /><text x={width - 90} y={T + 9} fill="var(--mute)">แกน 3</text>
        <line x1={width - 110} x2={width - 94} y1={T + 20} y2={T + 20} stroke="var(--general)" strokeWidth="1.4" strokeDasharray="5 3" /><text x={width - 90} y={T + 23} fill="var(--mute)">แกน 2</text>
      </g>
    </svg>
  );
}

export function BeamElevation({ d, width = 320 }: { d: BeamDesign; width?: number }) {
  const pad = 14, h = 51, span = width - 2 * pad;
  return <svg viewBox={`0 0 ${width} 95`} width="100%" role="img" aria-label="ตำแหน่งตรวจเหล็กคาน">
    <rect x={pad} y={12} width={span} height={h} fill={CONC} stroke={INK} />
    {[0.08, 0.5, 0.92].map((t) => <line key={t} x1={pad + span * t} x2={pad + span * t} y1={12} y2={12 + h} stroke={BAR} strokeDasharray="4 3" />)}
    <g fill={INK} fontSize="10" textAnchor="middle">
      <text x={width / 2} y={79}>{d.stirrup} @ {d.s} mm · L = {fmt(d.L, 2)} m</text>
      <text x={width / 2} y={92}>ตรวจระยะฝังยึดและระยะตัดเหล็กก่อนออกแบบก่อสร้าง</text>
    </g>
  </svg>;
}

export function BeamGoverningTable({ d, units = 'kN' }: { d: BeamDesign; units?: UnitSys }) {
  const unit = UNIT_SYS[units];
  const rows: [BeamCheck, string, number, string][] = [
    ['mTopI', 'M3− ปลาย i', -d.top.i, unit.M], ['mTopMid', 'M3− กลางช่วง', -d.top.mid, unit.M],
    ['mTopJ', 'M3− ปลาย j', -d.top.j, unit.M], ['mBot', 'M3+ ล่าง', d.bot, unit.M],
    ['Vu', '|V2|', d.Vu, unit.F], ['Tu', '|T|', d.Tu, unit.M], ['defl', 'แอ่นตัวเทียบปลายคาน', d.defl, 'mm'],
  ];
  return <table className="table"><thead><tr><th>รายการ</th><th>ค่า</th><th>ชุดโหลดคุม · ระยะจาก i</th></tr></thead><tbody>
    {rows.map(([key, label, value, u]) => {
      const entry = d.governing?.[key];
      return <tr key={key}><td>{label}</td><td className="num">{fmt(value * (key === 'defl' ? 1000 : unit.f), key === 'defl' ? 2 : unit.d)} {u}</td>
        <td>{entry ? <>{entry.combo} · {fmt(entry.station, 2)} m{entry.member !== d.id && <><br />{entry.member}</>}</> : '—'}</td></tr>;
    })}
  </tbody></table>;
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
