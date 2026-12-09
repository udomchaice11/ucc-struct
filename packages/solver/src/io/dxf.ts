// AutoCAD DXF (ASCII R12): 3D model lines, or a floor plan for SAFE and drafting
import type { Model } from '../types';
import { endsOf, fmtN, ModelBuilder, type ImportResult } from './common';

function pairsOf(text: string): [number, string][] {
  const lines = text.split(/\r?\n/);
  const out: [number, string][] = [];
  for (let k = 0; k + 1 < lines.length; k += 2) out.push([Number(lines[k].trim()), lines[k + 1].trim()]);
  return out;
}

/**
 * Reads LINE, LWPOLYLINE and POLYLINE/VERTEX entities as members. Layers whose name contains COL or เสา,
 * or vertical lines, become columns. Coordinates are scaled by `scale` to metres (mm drawings: 0.001).
 */
export function readDXF(text: string, fileName = 'DXF', opts: { scale?: number; size?: [number, number]; colSize?: [number, number] } = {}): ImportResult {
  const B = new ModelBuilder(1e-3);
  const P = pairsOf(text);
  let scale = opts.scale ?? 0;
  const ins = P.findIndex(([c, v]) => c === 9 && v === '$INSUNITS');
  if (!scale && ins >= 0) scale = ({ 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1 } as Record<string, number>)[P[ins + 1]?.[1]] ?? 0;
  const segs: { layer: string; a: number[]; b: number[] }[] = [];
  let k = P.findIndex(([c, v]) => c === 2 && v === 'ENTITIES');
  if (k < 0) k = 0;
  while (k < P.length) {
    const [c, v] = P[k];
    if (c !== 0) { k++; continue; }
    const type = v;
    const ent: [number, string][] = [];
    k++;
    while (k < P.length && P[k][0] !== 0) ent.push(P[k++]);
    const g = (code: number) => ent.filter(([cc]) => cc === code).map(([, vv]) => Number(vv));
    const layer = ent.find(([cc]) => cc === 8)?.[1] ?? '0';
    if (type === 'LINE') segs.push({ layer, a: [g(10)[0], g(20)[0], g(30)[0] ?? 0], b: [g(11)[0], g(21)[0], g(31)[0] ?? 0] });
    else if (type === 'LWPOLYLINE') {
      const xs = g(10), ys = g(20), z = g(38)[0] ?? 0, closed = (g(70)[0] ?? 0) & 1;
      for (let i = 0; i + 1 < xs.length; i++) segs.push({ layer, a: [xs[i], ys[i], z], b: [xs[i + 1], ys[i + 1], z] });
      if (closed && xs.length > 2) segs.push({ layer, a: [xs[xs.length - 1], ys[ys.length - 1], z], b: [xs[0], ys[0], z] });
    } else if (type === 'POLYLINE') {
      const verts: number[][] = [];
      while (k < P.length && P[k][1] !== 'SEQEND') {
        if (P[k][0] === 0 && P[k][1] === 'VERTEX') {
          k++;
          const ve: [number, string][] = [];
          while (k < P.length && P[k][0] !== 0) ve.push(P[k++]);
          const gv = (code: number) => Number(ve.find(([cc]) => cc === code)?.[1] ?? 0);
          verts.push([gv(10), gv(20), gv(30)]);
        } else k++;
      }
      for (let i = 0; i + 1 < verts.length; i++) segs.push({ layer, a: verts[i], b: verts[i + 1] });
    } else if (type === 'EOF') break;
  }
  if (!scale) {
    const mx = Math.max(0, ...segs.flatMap((s) => [...s.a, ...s.b].map(Math.abs)));
    scale = mx > 500 ? 0.001 : 1;
    B.warnings.push(scale === 0.001 ? 'ไฟล์ไม่ระบุหน่วย พิกัดใหญ่จึงถือว่าเป็นมิลลิเมตร' : 'ไฟล์ไม่ระบุหน่วย ถือว่าเป็นเมตร');
  }
  const beamSec = B.rect(...(opts.size ?? [0.3, 0.6]), undefined, 'B');
  const colSec = B.rect(...(opts.colSize ?? [0.4, 0.4]), undefined, 'C');
  let n = 0, skipped = 0;
  for (const s of segs) {
    const a = s.a.map((v) => v * scale), b = s.b.map((v) => v * scale);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (L < 0.01) { skipped++; continue; }
    const vertical = Math.abs(b[2] - a[2]) / L > 0.98;
    const isCol = vertical || /col|เสา/i.test(s.layer);
    const [p, q] = isCol && a[2] > b[2] ? [b, a] : [a, b];
    const i = B.node(p[0], p[1], p[2]), j = B.node(q[0], q[1], q[2]);
    B.member({ id: `${isCol ? 'C' : 'B'}${++n}`, i, j, section: isCol ? colSec : beamSec, kind: isCol ? 'column' : vertical ? 'column' : Math.abs(b[2] - a[2]) / L < 0.02 ? 'beam' : 'brace' });
  }
  if (skipped) B.warnings.push(`ข้ามเส้นสั้นกว่า 1 cm ${skipped} เส้น`);
  const zMin = Math.min(...B.nodes.map((x) => x.z));
  for (const m of B.members) if (m.kind === 'column') { const a = B.nodes.find((x) => x.id === m.i)!; if (Math.abs(a.z - zMin) < 1e-6) B.support(a.id, [true, true, true, true, true, true]); }
  B.warnings.push('DXF มีแต่เส้น: หน้าตัดเป็นค่าเริ่มต้น ไม่มีน้ำหนักบรรทุก ฐานเสาที่ระดับต่ำสุดเป็นจุดยึดแน่น');
  const model = B.build(fileName.replace(/\.[^.]+$/, ''), 'DXF');
  return { model, warnings: B.warnings, summary: `${segs.length} เส้น → ${model.members.length} ชิ้นส่วน · ${model.nodes.length} node` };
}

function header(o: string[]) {
  o.push('0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$INSUNITS', '70', '6', '0', 'ENDSEC');
}
const line = (o: string[], layer: string, a: number[], b: number[], color?: number) => {
  o.push('0', 'LINE', '8', layer);
  if (color) o.push('62', String(color));
  o.push('10', fmtN(a[0]), '20', fmtN(a[1]), '30', fmtN(a[2]), '11', fmtN(b[0]), '21', fmtN(b[1]), '31', fmtN(b[2]));
};
const text = (o: string[], layer: string, x: number, y: number, z: number, h: number, s: string) => o.push('0', 'TEXT', '8', layer, '10', fmtN(x), '20', fmtN(y), '30', fmtN(z), '40', fmtN(h), '1', s);
const poly = (o: string[], layer: string, pts: number[][], z = 0) => {
  o.push('0', 'POLYLINE', '8', layer, '66', '1', '70', '1', '10', '0', '20', '0', '30', fmtN(z));
  for (const p of pts) o.push('0', 'VERTEX', '8', layer, '10', fmtN(p[0]), '20', fmtN(p[1]), '30', fmtN(z));
  o.push('0', 'SEQEND', '8', layer);
};

/** 3D centre-line model in metres: layers COLUMNS, BEAMS, BRACES, LABELS. */
export function writeDXF(model: Model, opts: { labels?: boolean } = {}): string {
  const o: string[] = [];
  header(o);
  o.push('0', 'SECTION', '2', 'ENTITIES');
  for (const m of model.members) {
    const [a, b] = endsOf(model, m);
    const layer = m.kind === 'column' ? 'COLUMNS' : m.kind === 'brace' ? 'BRACES' : 'BEAMS';
    line(o, layer, a, b, m.kind === 'column' ? 5 : 3);
    if (opts.labels) text(o, 'LABELS', (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, 0.15, m.id);
  }
  o.push('0', 'ENDSEC', '0', 'EOF');
  return o.join('\r\n');
}

/**
 * Floor plan at level z for SAFE or drafting: beams as centre lines, columns as outlines,
 * slab panels as closed outlines, grid lines with labels. Metres, 2D.
 */
export function writePlanDXF(model: Model, z: number): string {
  const o: string[] = [];
  header(o);
  o.push('0', 'SECTION', '2', 'ENTITIES');
  const N = new Map(model.nodes.map((n) => [n.id, n]));
  const at = (v: number) => Math.abs(v - z) < 1e-4;
  for (const m of model.members) {
    const a = N.get(m.i)!, b = N.get(m.j)!;
    if (m.kind !== 'column' && at(a.z) && at(b.z)) line(o, 'BEAMS', [a.x, a.y, 0], [b.x, b.y, 0], 3);
    if (m.kind === 'column' && (at(a.z) || at(b.z))) {
      const s = model.sections.find((x) => x.id === m.section)?.shape;
      const bw = (s?.b ?? 0.4) / 2, hd = (s?.h ?? 0.4) / 2;
      poly(o, 'COLUMNS', [[a.x - bw, a.y - hd], [a.x + bw, a.y - hd], [a.x + bw, a.y + hd], [a.x - bw, a.y + hd]]);
    }
  }
  for (const p of model.meta?.slabs ?? []) if (at(p.z)) poly(o, 'SLABS', [[p.x0, p.y0], [p.x1, p.y0], [p.x1, p.y1], [p.x0, p.y1]]);
  const gx = model.meta?.gridX ?? [], gy = model.meta?.gridY ?? [];
  if (gx.length && gy.length) {
    const x0 = Math.min(...gx.map((g) => g.x)) - 1.5, x1 = Math.max(...gx.map((g) => g.x)) + 1.5;
    const y0 = Math.min(...gy.map((g) => g.y)) - 1.5, y1 = Math.max(...gy.map((g) => g.y)) + 1.5;
    for (const g of gx) { line(o, 'GRID', [g.x, y0, 0], [g.x, y1, 0], 8); text(o, 'GRID', g.x - 0.15, y1 + 0.3, 0, 0.35, g.label); }
    for (const g of gy) { line(o, 'GRID', [x0, g.y, 0], [x1, g.y, 0], 8); text(o, 'GRID', x0 - 0.6, g.y - 0.15, 0, 0.35, g.label); }
  }
  o.push('0', 'ENDSEC', '0', 'EOF');
  return o.join('\r\n');
}
