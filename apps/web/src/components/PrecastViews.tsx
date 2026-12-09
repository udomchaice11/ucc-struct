import type { PrecastWallResult, StairResult } from '@udomstr/solver';
import { fmt } from '../lib/format';

const INK = 'var(--ink)';
const BAR = '#c2410c';
const CONC = 'color-mix(in srgb, var(--bg3) 70%, var(--panel-solid))';
const GROUT = 'color-mix(in srgb, #8b9bb0 35%, var(--panel-solid))';
const STC = { ok: '#12804f', warn: '#a35f00', fail: '#c62a45' } as const;

/** Wall elevation: panels per story, openings, joints, panel marks and status. */
export function WallElevation({ r, width = 760, selected, onPick }: { r: PrecastWallResult; width?: number; selected?: string | null; onPick?: (id: string) => void }) {
  const { input } = r;
  const H = input.storyHeights.reduce((s, h) => s + h, 0);
  const pad = 64;
  const k = Math.min((width - 2 * pad) / input.length, 420 / H);
  const W = input.length * k, Ht = H * k;
  const X = (x: number) => pad + x * k;
  const Y = (z: number) => 24 + Ht - z * k;
  const zs = [0];
  input.storyHeights.forEach((h) => zs.push(zs[zs.length - 1] + h));
  return (
    <svg viewBox={`0 0 ${W + 2 * pad} ${Ht + 70}`} width="100%" role="img" aria-label={`รูปด้านผนัง ${input.name} แบ่งเป็น ${r.cuts.length - 1} แผ่นต่อชั้น`}>
      {zs.map((z, i) => (
        <g key={i}>
          <line x1={X(0) - 12} x2={X(input.length) + 10} y1={Y(z)} y2={Y(z)} stroke="var(--line2)" strokeDasharray="4 3" />
          <text x={X(0) - 14} y={Y(z) + 4} textAnchor="end" fontSize="10.5" fill="var(--dim)" fontFamily="var(--mono)">+{fmt(z, 2)}</text>
        </g>
      ))}
      {r.panels.map((p) => {
        const z0 = zs[p.story - 1] + input.jointH;
        const sel = selected === p.id;
        return (
          <g key={p.id} onClick={() => onPick?.(p.id)} style={{ cursor: onPick ? 'pointer' : undefined }}>
            <rect x={X(p.x0)} y={Y(z0 + p.height)} width={p.width * k} height={p.height * k} fill={CONC} stroke={sel ? 'var(--acc)' : INK} strokeWidth={sel ? 2.4 : 1} />
            {p.openings.map((o, i) => <rect key={i} x={X(p.x0 + o.x)} y={Y(z0 + o.sill + o.h)} width={o.w * k} height={Math.min(o.h, p.height - o.sill) * k} fill="var(--panel-solid)" stroke={INK} strokeWidth="0.8" />)}
            <rect x={X(p.x0)} y={Y(z0)} width={p.width * k} height={input.jointH * k + 1} fill={GROUT} />
            <circle cx={X(p.x0) + 9} cy={Y(z0 + p.height) + 10} r="4" fill={STC[p.status]} />
            <text x={X(p.x0) + 17} y={Y(z0 + p.height) + 14} fontSize="11" fontWeight="600" fill={INK} fontFamily="var(--mono)">{p.id}</text>
            <text x={X(p.x0) + 17} y={Y(z0 + p.height) + 27} fontSize="9.5" fill="var(--mute)" fontFamily="var(--mono)">{fmt(p.tonnes, 1)} t</text>
          </g>
        );
      })}
      {r.cuts.slice(0, -1).map((c, i) => (
        <g key={i}>
          <line x1={X(c)} x2={X(r.cuts[i + 1])} y1={Y(0) + 24} y2={Y(0) + 24} stroke="var(--mute)" />
          <line x1={X(c)} x2={X(c)} y1={Y(0) + 19} y2={Y(0) + 29} stroke="var(--mute)" />
          <text x={(X(c) + X(r.cuts[i + 1])) / 2} y={Y(0) + 40} textAnchor="middle" fontSize="10.5" fill={INK} fontFamily="var(--mono)">{fmt(r.cuts[i + 1] - c, 2)}</text>
        </g>
      ))}
      <line x1={X(input.length)} x2={X(input.length)} y1={Y(0) + 19} y2={Y(0) + 29} stroke="var(--mute)" />
    </svg>
  );
}

/** Horizontal joint: grout bed, grouted splice sleeve, slab bearing. */
export function HorizontalJoint({ r, width = 340 }: { r: PrecastWallResult; width?: number }) {
  const t = r.input.t * 1000;
  const k = 150 / Math.max(t, 150);
  const cx = width / 2, w = t * k;
  const top = 18, bedY = 170, bed = Math.max(6, r.input.jointH * 1000 * k);
  return (
    <svg viewBox={`0 0 ${width} 300`} width="100%" role="img" aria-label="รายละเอียดรอยต่อแนวนอนของผนังสำเร็จรูป">
      <rect x={cx - w / 2} y={top} width={w} height={bedY - top} fill={CONC} stroke={INK} />
      <rect x={cx - w / 2} y={bedY + bed} width={w} height={300 - bedY - bed - 16} fill={CONC} stroke={INK} />
      <rect x={cx - w / 2} y={bedY} width={w} height={bed} fill={GROUT} stroke={INK} strokeDasharray="3 2" />
      <rect x={cx + w / 2} y={bedY + bed - 2} width={width - cx - w / 2 - 14} height={22} fill="color-mix(in srgb, var(--acc) 10%, var(--panel-solid))" stroke={INK} />
      <rect x={14} y={bedY + bed - 2} width={cx - w / 2 - 14} height={22} fill="color-mix(in srgb, var(--acc) 10%, var(--panel-solid))" stroke={INK} />
      <rect x={cx - 9} y={bedY - 95} width={18} height={95} rx={3} fill="var(--panel-solid)" stroke={INK} />
      <line x1={cx} x2={cx} y1={bedY - 140} y2={bedY - 50} stroke={BAR} strokeWidth="3" />
      <line x1={cx} x2={cx} y1={bedY - 45} y2={bedY + bed + 90} stroke={BAR} strokeWidth="3" />
      <g fontSize="10.5" fill={INK}>
        <text x={cx + 16} y={bedY - 60}>ปลอกต่อเหล็กอัดน้ำปูน</text>
        <text x={cx + 16} y={bedY - 46} fill="var(--mute)">{`DB${r.input.sleeveBar}`}</text>
        <text x={cx + w / 2 + 6} y={bedY + bed + 36}>พื้นวางบนผนัง ≥ {Math.round(r.bearing.length * 1000)} mm</text>
        <text x={16} y={bedY - 6}>grout {Math.round(r.input.jointH * 1000)} mm</text>
        <text x={16} y={bedY + 8} fill="var(--mute)">f'c {r.input.fcGrout} MPa</text>
        <text x={cx - w / 2 - 6} y={top + 14} textAnchor="end">แผ่นบน</text>
        <text x={cx - w / 2 - 6} y={290} textAnchor="end">แผ่นล่าง</text>
        <text x={cx} y={top - 4} textAnchor="middle" fill="var(--mute)" fontFamily="var(--mono)">t = {Math.round(t)} mm</text>
      </g>
    </svg>
  );
}

/** Vertical joint in plan: shear keys, overlapping loop bars, core bar, in-situ grout. */
export function VerticalJoint({ r, width = 340 }: { r: PrecastWallResult; width?: number }) {
  const t = r.input.t * 1000;
  const k = 110 / Math.max(t, 120);
  const h = t * k, y0 = 70, gap = Math.max(26, r.input.jointV * 1000 * k * 4);
  const cx = width / 2;
  const key = (x: number, dir: 1 | -1) => `M${x},${y0 + h * 0.25} l${dir * 10},6 l0,${h * 0.5 - 12} l${-dir * 10},6`;
  return (
    <svg viewBox={`0 0 ${width} 230`} width="100%" role="img" aria-label="รายละเอียดรอยต่อแนวดิ่งระหว่างแผ่นผนัง (แปลน)">
      <path d={`M14,${y0} L${cx - gap / 2},${y0} L${cx - gap / 2},${y0 + h} L14,${y0 + h} Z`} fill={CONC} stroke={INK} />
      <path d={`M${width - 14},${y0} L${cx + gap / 2},${y0} L${cx + gap / 2},${y0 + h} L${width - 14},${y0 + h} Z`} fill={CONC} stroke={INK} />
      <rect x={cx - gap / 2} y={y0} width={gap} height={h} fill={GROUT} />
      <path d={key(cx - gap / 2, 1)} fill={GROUT} stroke={INK} />
      <path d={key(cx + gap / 2, -1)} fill={GROUT} stroke={INK} />
      <path d={`M${cx - 70},${y0 + h * 0.3} L${cx + gap / 2 - 4},${y0 + h * 0.3} A${h * 0.2},${h * 0.2} 0 0 1 ${cx + gap / 2 - 4},${y0 + h * 0.7} L${cx - 70},${y0 + h * 0.7}`} fill="none" stroke={BAR} strokeWidth="2.4" />
      <path d={`M${cx + 70},${y0 + h * 0.35} L${cx - gap / 2 + 4},${y0 + h * 0.35} A${h * 0.15},${h * 0.15} 0 0 0 ${cx - gap / 2 + 4},${y0 + h * 0.65} L${cx + 70},${y0 + h * 0.65}`} fill="none" stroke={BAR} strokeWidth="2.4" opacity=".75" />
      <circle cx={cx} cy={y0 + h / 2} r="5" fill={BAR} />
      <g fontSize="10.5" fill={INK}>
        <text x={cx} y={y0 - 12} textAnchor="middle">เทคอนกรีต/grout ในที่ + ร่องกันเฉือน (shear key)</text>
        <text x={14} y={y0 + h + 28}>{r.vJoint.loops}</text>
        <text x={14} y={y0 + h + 44} fill="var(--mute)" fontFamily="var(--mono)">q = {fmt(r.vJoint.q, 1)} kN/m · V = {fmt(r.vJoint.V, 1)} kN · Avf = {fmt(r.vJoint.Avf, 0)} mm²</text>
      </g>
    </svg>
  );
}

/** Stair flight section with steps, waist and main bars. */
export function StairSection({ s, width = 360 }: { s: StairResult; width?: number }) {
  const { span, riser, tread, t } = s.input;
  const n = Math.max(2, Math.round(span / tread));
  const rise = n * riser;
  const k = Math.min((width - 40) / span, 160 / rise);
  const x0 = 20, y0 = 30 + rise * k;
  const pts: string[] = [`${x0},${y0}`];
  for (let i = 0; i < n; i++) pts.push(`${x0 + i * tread * k},${y0 - (i + 1) * riser * k}`, `${x0 + (i + 1) * tread * k},${y0 - (i + 1) * riser * k}`);
  const th = (t / s.cos) * k;
  const end = [x0 + n * tread * k, y0 - rise * k];
  return (
    <svg viewBox={`0 0 ${width} ${rise * k + 90}`} width="100%" role="img" aria-label="หน้าตัดบันได">
      <polygon points={`${pts.join(' ')} ${end[0]},${end[1] + th} ${x0},${y0 + th}`} fill={CONC} stroke={INK} />
      <line x1={x0 + 6} y1={y0 + th - 6} x2={end[0] - 6} y2={end[1] + th - 6} stroke={BAR} strokeWidth="2.6" />
      <g fontSize="10.5" fill={INK} fontFamily="var(--mono)">
        <text x={x0} y={y0 + th + 22}>ล่าง {s.main} · กระจาย {s.dist}</text>
        <text x={x0} y={y0 + th + 38} fill="var(--mute)">L = {fmt(span, 2)} m · ลูกตั้ง {Math.round(riser * 1000)} · ลูกนอน {Math.round(tread * 1000)} · ท้อง {Math.round(t * 1000)} mm</text>
      </g>
    </svg>
  );
}
