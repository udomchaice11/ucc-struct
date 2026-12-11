import { useEffect, useRef } from 'react';
import { memberStations, type LoadResult, type Model, type NodeDef } from '@udomstr/solver';
import { slabLoadForCase } from '../lib/appliedLoads';
import { fmt } from '../lib/format';
import { reportUnit, type ReportLanguage, type ReportUnits } from './EngineeringChecks';
import { LabelSpace } from '../lib/labelSpace';

type PlanKind = 'frame' | 'load' | 'M3' | 'V2' | 'UZ' | 'reaction';
const captions = (f: string, m: string, d: string, q: string, p: string): Record<PlanKind, [string, string]> => ({
  frame: ['คาน เสา และแผงพื้น', 'Framing and floor panels'],
  load: [`โหลดพื้น q (${p}) · โหลดคาน q̄z (${q}) เฉลี่ยตลอดชิ้น เฉพาะโหลด Global Z ที่กำหนด`, `Floor load q (${p}) and beam-average q̄z (${q}), applied global-Z loads`],
  M3: [`โมเมนต์ M3 (${m}) · ค่าสูงสุดสัมบูรณ์พร้อมเครื่องหมาย`, `Moment M3 (${m}) · signed absolute maximum`],
  V2: [`แรงเฉือน V2 (${f}) · ค่าสูงสุดสัมบูรณ์พร้อมเครื่องหมาย`, `Shear V2 (${f}) · signed absolute maximum`],
  UZ: [`การเคลื่อนตัวแนวดิ่ง UZ (${d}) · ลบคือเคลื่อนลง`, `Vertical displacement UZ (${d}) · negative down`],
  reaction: [`แรงปฏิกิริยาแนวดิ่ง RZ (${f}) · บวกคือแรงขึ้น`, `Vertical support reaction RZ (${f}) · positive upwards`],
});

function drawPlan(ctx: CanvasRenderingContext2D, model: Model, level: number, kind: PlanKind, result: LoadResult, width: number, height: number, factors: Record<string, number>, units: ReportUnits) {
  const indices = new Map(model.nodes.map((node, index) => [node.id, { node, index }]));
  const onLevel = (z: number) => Math.abs(z - level) < 1e-6;
  const levelNodes = model.nodes.filter((node) => onLevel(node.z));
  const panels = kind === 'frame' || kind === 'load' ? (model.meta?.slabs ?? []).filter((panel) => onLevel(panel.z)) : [];
  const minX = Math.min(...levelNodes.map((node) => node.x), ...panels.map((panel) => panel.x0));
  const minY = Math.min(...levelNodes.map((node) => node.y), ...panels.map((panel) => panel.y0));
  const spanX = Math.max(...levelNodes.map((node) => node.x), ...panels.map((panel) => panel.x1)) - minX;
  const spanY = Math.max(...levelNodes.map((node) => node.y), ...panels.map((panel) => panel.y1)) - minY;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  if (!levelNodes.length) return;
  const scale = Math.min((width - 190) / Math.max(1, spanX), (height - 116) / Math.max(1, spanY));
  const x = (position: number) => (width - spanX * scale) / 2 + (position - minX) * scale;
  const y = (position: number) => (height + spanY * scale) / 2 - (position - minY) * scale;
  const ink = '#19323b', negative = '#a32c66', positive = '#116e79';
  const line = (ax: number, ay: number, bx: number, by: number, color: string, weight: number) => {
    ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = weight;
    ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  };
  const labels: { value: string; x: number; y: number; color: string; priority: number }[] = [];
  const tag = (value: string, px: number, py: number, color = ink, priority = 0) => {
    labels.push({ value, x: px, y: py, color, priority });
  };
  const factor = (dimension: Parameters<typeof reportUnit>[0]) => reportUnit(dimension, units).factor;
  const loadFactors = Object.entries(factors);
  const beamLoads = new Map<string, number>();
  if (kind === 'load') for (const load of model.memberLoads) {
    if (load.dir !== 'GZ') continue;
    const q = ((load.w + (load.w2 ?? load.w)) / 2) * ((load.b ?? 1) - (load.a ?? 0)) * (factors[load.case] ?? 0);
    beamLoads.set(load.member, (beamLoads.get(load.member) ?? 0) + q);
  }
  if (kind === 'frame' && !panels.length) {
    ctx.fillStyle = '#e4f0ef';
    ctx.strokeStyle = '#89a9ab';
    ctx.lineWidth = 1;
    for (const shell of model.shells ?? []) {
      const nodes = shell.nodes.map((id) => indices.get(id)?.node);
      if (nodes.some((n) => !n || !onLevel(n.z))) continue;
      ctx.beginPath();
      nodes.forEach((node, i) => i === 0 ? ctx.moveTo(x(node!.x), y(node!.y)) : ctx.lineTo(x(node!.x), y(node!.y)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  for (const panel of panels) {
    ctx.fillStyle = kind === 'load' ? '#faf0df' : '#e4f0ef';
    ctx.fillRect(x(panel.x0), y(panel.y1), (panel.x1 - panel.x0) * scale, (panel.y1 - panel.y0) * scale);
    if (panels.length > 70) continue;
    const label = kind === 'frame' ? panel.id : `q ${fmt(loadFactors.reduce((sum, [id, factor]) => sum + factor * slabLoadForCase(panel, id), 0) * factor('kN/m²'), 2)}`;
    tag(label, x((panel.x0 + panel.x1) / 2), y((panel.y0 + panel.y1) / 2), kind === 'load' ? '#875017' : ink);
  }
  ctx.setLineDash([7, 6]);
  for (const grid of model.meta?.gridX ?? []) line(x(grid.x), 35, x(grid.x), height - 35, '#bec9d2', 1.25);
  for (const grid of model.meta?.gridY ?? []) line(42, y(grid.y), width - 42, y(grid.y), '#bec9d2', 1.25);
  ctx.setLineDash([]);
  for (const grid of model.meta?.gridX ?? []) tag(grid.label, x(grid.x), 22, ink, 3);
  for (const grid of model.meta?.gridY ?? []) tag(grid.label, 27, y(grid.y), ink, 3);
  const beams = model.members.flatMap((member) => {
    const a = indices.get(member.i)?.node, b = indices.get(member.j)?.node;
    return member.kind !== 'column' && a && b && onLevel(a.z) && onLevel(b.z) ? [{ member, a, b }] : [];
  });
  const diagrams = kind === 'M3' || kind === 'V2' ? beams.flatMap(({ member, a, b }) => {
    if (!result.end[member.id] || !result.local[member.id]) return [];
    const st = memberStations(model, result, member.id, 13, false);
    return [{ a, b, length: st.L, positions: st.s, values: st[kind] }];
  }) : [];
  const peak = diagrams.reduce((max, item) => Math.max(max, ...item.values.map(Math.abs)), 0);
  if (peak > 1e-9) for (const diagram of diagrams) {
    const { a, b, positions, values, length } = diagram;
    const ax = x(a.x), ay = y(a.y), dx = x(b.x) - ax, dy = y(b.y) - ay;
    const span = Math.hypot(dx, dy);
    if (span < 1e-8) continue;
    const origin = (t: number): [number, number] => [ax + dx * t, ay + dy * t];
    const offset = (t: number, value: number): [number, number] => {
      const [px, py] = origin(t);
      const height = 38 * value / peak;
      return [px - dy * height / span, py + dx * height / span];
    };
    const section = (ta: number, tb: number, va: number, vb: number) => {
      ctx.beginPath();
      ctx.moveTo(...origin(ta)); ctx.lineTo(...offset(ta, va));
      ctx.lineTo(...offset(tb, vb)); ctx.lineTo(...origin(tb)); ctx.closePath();
      const signColor = va + vb >= 0 ? positive : negative;
      ctx.fillStyle = `${signColor}42`; ctx.fill();
      line(...offset(ta, va), ...offset(tb, vb), signColor, 2.4);
    };
    for (let i = 1; i < positions.length; i++) {
      const ta = positions[i - 1] / length, tb = positions[i] / length, va = values[i - 1], vb = values[i];
      if (ta === tb) continue;
      if (va * vb < 0) {
        const mid = ta + (tb - ta) * va / (va - vb);
        section(ta, mid, va, 0); section(mid, tb, 0, vb);
      } else section(ta, tb, va, vb);
    }
    if (beams.length <= 60) {
      const i = values.reduce((best, value, index) => Math.abs(value) > Math.abs(values[best]) ? index : best, 0);
      if (Math.abs(values[i]) > peak * 0.03) tag(fmt(values[i] * factor(kind === 'M3' ? 'kN·m' : 'kN'), 1), ...offset(positions[i] / length, values[i]), values[i] >= 0 ? positive : negative, Math.abs(values[i]) / peak);
    }
  }
  for (const { member, a, b } of beams) {
    line(x(a.x), y(a.y), x(b.x), y(b.y), ink, kind === 'frame' ? 5 : 2);
    if (beams.length > 60) continue;
    const q = beamLoads.get(member.id) ?? 0;
    const label = kind === 'frame' ? member.name ?? member.id : kind === 'load' && Math.abs(q) > 1e-9 ? `q̄z ${fmt(q * factor('kN/m'), 1)}` : '';
    if (label) tag(label, x((a.x + b.x) / 2), y((a.y + b.y) / 2) - 15, kind === 'load' ? '#875017' : ink);
  }
  const columns = new Set(model.members.filter((member) => member.kind === 'column').flatMap((member) => [member.i, member.j]));
  const marker = (node: NodeDef) => ctx.fillRect(x(node.x) - 4, y(node.y) - 4, 8, 8);
  ctx.fillStyle = ink;
  for (const node of levelNodes) if (columns.has(node.id) || result.reactions[node.id]) marker(node);
  if (kind === 'reaction' || kind === 'UZ') for (const node of levelNodes) {
    const number = kind === 'reaction' ? result.reactions[node.id]?.[2] : result.disp[indices.get(node.id)!.index * 6 + 2] * 1000;
    if (number != null && Number.isFinite(number)) tag(fmt(number * factor(kind === 'reaction' ? 'kN' : 'mm'), 2), x(node.x), y(node.y) + 17, number < 0 ? negative : positive);
  }

  const space = new LabelSpace(width, height, 6);
  ctx.font = '600 21px "IBM Plex Sans Thai", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const label of labels.sort((a, b) => b.priority - a.priority)) {
    const width = ctx.measureText(label.value).width + 8;
    const left = label.x - width / 2, top = label.y - 13;
    if (!space.place({ left, top, width, height: 26 })) continue;
    ctx.fillStyle = '#fffffff2';
    ctx.fillRect(left, top, width, 26);
    ctx.fillStyle = label.color;
    ctx.fillText(label.value, label.x, label.y);
  }
}

export default function ReportPlan({ model, result, level, kind, comboFactors, language = 'th', units = 'kN' }: { model: Model; result: LoadResult; level: number; kind: PlanKind; comboFactors?: Record<string, number>; language?: ReportLanguage; units?: ReportUnits }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) drawPlan(ctx, model, level, kind, result, canvas.width, canvas.height, comboFactors ?? { [result.id]: 1 }, units);
  }, [model, result, level, kind, comboFactors, units]);
  const names = (['kN', 'kN·m', 'mm', 'kN/m', 'kN/m²'] as const).map((dimension) => reportUnit(dimension, units).name);
  const caption = captions(names[0], names[1], names[2], names[3], names[4])[kind][language === 'th' ? 0 : 1];
  return <figure className="report-plan">
    <canvas ref={ref} width={1200} height={475} role="img" aria-label={caption} />
    <figcaption>{caption}{(kind === 'M3' || kind === 'V2') && (language === 'th' ? ' · เขียวน้ำเงิน + / ม่วงแดง −' : ' · teal + / magenta −')}</figcaption>
  </figure>;
}
