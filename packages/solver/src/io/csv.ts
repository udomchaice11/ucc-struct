// CSV tables for Excel: geometry, reactions, member forces, design; and a member table that can be read back
import { memberStations } from '../diagram';
import type { DesignSummary } from '../design';
import type { LoadResult, Model } from '../types';
import { endsOf, fmtN, ModelBuilder, num, type ImportResult } from './common';

const cell = (v: string | number) => {
  const s = typeof v === 'number' ? fmtN(v, 4) : v;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const table = (head: string[], rows: (string | number)[][]) => '﻿' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';

export function nodesCSV(model: Model): string {
  const sup = new Map(model.supports.map((s) => [s.node, s.fix.map((v) => (v ? '1' : '0')).join('')]));
  return table(['node', 'x (m)', 'y (m)', 'z (m)', 'restraint UX UY UZ RX RY RZ'], model.nodes.map((n) => [n.id, n.x, n.y, n.z, sup.get(n.id) ?? '']));
}

/** One row per member with both end points; this layout can be read back with readMembersCSV. */
export function membersCSV(model: Model): string {
  const grp = new Map<string, string>();
  for (const g of model.groups ?? []) for (const id of g.members) grp.set(id, g.name);
  return table(['id', 'kind', 'x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'b (m)', 'h (m)', 'section', 'length (m)', 'release', 'group'], model.members.map((m) => {
    const [a, b] = endsOf(model, m);
    const s = model.sections.find((x) => x.id === m.section);
    const r = m.releases;
    const rel = r ? [r.i?.T && 'Ti', r.i?.M2 && 'M2i', r.i?.M3 && 'M3i', r.j?.T && 'Tj', r.j?.M2 && 'M2j', r.j?.M3 && 'M3j'].filter(Boolean).join(' ') : '';
    return [m.id, m.kind ?? '', a[0], a[1], a[2], b[0], b[1], b[2], s?.shape?.b ?? '', s?.shape?.h ?? '', s?.name ?? m.section, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), rel, grp.get(m.id) ?? ''];
  }));
}

export function reactionsCSV(r: LoadResult): string {
  return table(['node', 'FX (kN)', 'FY (kN)', 'FZ (kN)', 'MX (kN·m)', 'MY (kN·m)', 'MZ (kN·m)', 'case'], Object.entries(r.reactions).map(([n, v]) => [n, ...v, r.id]));
}

export function forcesCSV(model: Model, r: LoadResult, stations = 5): string {
  const rows: (string | number)[][] = [];
  for (const m of model.members) {
    const st = memberStations(model, r, m.id, stations, false);
    st.s.forEach((s, k) => rows.push([m.id, s, st.N[k], st.V2[k], st.V3[k], st.T[k], st.M2[k], st.M3[k], r.id]));
  }
  return table(['member', 'station (m)', 'N (kN)', 'V2 (kN)', 'V3 (kN)', 'T (kN·m)', 'M2 (kN·m)', 'M3 (kN·m)', 'case'], rows);
}

export function designCSV(ds: DesignSummary): string {
  const rows: (string | number)[][] = [];
  for (const b of ds.beams) rows.push(['beam', b.id, b.mark ?? '', `${b.b}x${b.h}`, b.barsTopI.label, b.barsBot.label, b.barsTopJ.label, `${b.stirrup}@${b.s}`, b.ratio, b.status]);
  for (const c of ds.columns) rows.push(['column', c.id, c.mark ?? '', `${c.b}x${c.h}`, c.bars.label, '', '', `${c.tie}@${c.s}`, c.ratio, c.status]);
  for (const f of ds.footings) rows.push(['footing', f.node, '', `${f.B}x${f.B}x${f.h} m`, f.bars, '', '', '', '', f.status]);
  return table(['type', 'id', 'mark', 'section (mm)', 'top i / main', 'bottom', 'top j', 'stirrup / tie', 'ratio', 'status'], rows);
}

function splitRow(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === sep) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** Reads a member table (x1,y1,z1,x2,y2,z2 required; id, kind, b, h, release optional). */
export function readMembersCSV(text: string, fileName = 'CSV'): ImportResult {
  const B = new ModelBuilder(1e-3);
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const sep = [',', ';', '\t'].sort((a, b) => lines[0].split(b).length - lines[0].split(a).length)[0];
  const head = splitRow(lines[0], sep).map((h) => h.toLowerCase().replace(/\s*\(.*\)$/, '').trim());
  const col = (k: string) => head.indexOf(k);
  for (const k of ['x1', 'y1', 'z1', 'x2', 'y2', 'z2']) if (col(k) < 0) throw new Error(`ไม่พบคอลัมน์ ${k} (ต้องมี x1, y1, z1, x2, y2, z2)`);
  let n = 0;
  for (const line of lines.slice(1)) {
    const r = splitRow(line, sep);
    const v = (k: string, d = 0) => (col(k) >= 0 ? num(r[col(k)], d) : d);
    const a = [v('x1'), v('y1'), v('z1')], b = [v('x2'), v('y2'), v('z2')];
    if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) < 1e-6) continue;
    const kindTxt = (col('kind') >= 0 ? r[col('kind')] : '').toLowerCase();
    const vertical = Math.abs(b[2] - a[2]) > 0.98 * Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const kind = kindTxt.startsWith('col') || kindTxt.startsWith('เสา') ? 'column' : kindTxt.startsWith('bra') ? 'brace' : kindTxt ? 'beam' : vertical ? 'column' : 'beam';
    const bw = v('b', kind === 'column' ? 0.4 : 0.3), h = v('h', kind === 'column' ? 0.4 : 0.6);
    const [p, q] = kind === 'column' && a[2] > b[2] ? [b, a] : [a, b];
    const rel = (col('release') >= 0 ? r[col('release')] : '').toLowerCase().split(/\s+/);
    B.member({
      id: (col('id') >= 0 && r[col('id')]) || `M${++n}`, i: B.node(p[0], p[1], p[2]), j: B.node(q[0], q[1], q[2]), section: B.rect(bw, h, undefined, kind === 'column' ? 'C' : 'B'), kind,
      releases: rel[0] ? { i: { T: rel.includes('ti'), M2: rel.includes('m2i'), M3: rel.includes('m3i') }, j: { T: rel.includes('tj'), M2: rel.includes('m2j'), M3: rel.includes('m3j') } } : undefined,
    });
    const g = col('group') >= 0 ? r[col('group')] : '';
    if (g) { let gg = B.groups.find((x) => x.name === g); if (!gg) { gg = { name: g, members: [] }; B.groups.push(gg); } gg.members.push(B.members[B.members.length - 1].id); }
  }
  B.splitInterior();
  const zMin = Math.min(...B.nodes.map((x) => x.z));
  for (const m of B.members) if (m.kind === 'column') { const a = B.nodes.find((x) => x.id === m.i)!; if (a.z - zMin < 1e-6) B.support(a.id, [true, true, true, true, true, true]); }
  B.warnings.push('ตาราง CSV มีแต่รูปทรง: ไม่มีน้ำหนักบรรทุก ฐานเสาที่ระดับต่ำสุดเป็นจุดยึดแน่น');
  const model = B.build(fileName.replace(/\.[^.]+$/, ''), 'CSV');
  return { model, warnings: B.warnings, summary: `${lines.length - 1} แถว → ${model.members.length} ชิ้นส่วน` };
}

export const MEMBERS_TEMPLATE = '﻿id,kind,x1,y1,z1,x2,y2,z2,b (m),h (m),release,group\r\nC1,column,0,0,0,0,0,3.5,0.4,0.4,,\r\nC2,column,6,0,0,6,0,3.5,0.4,0.4,,\r\nB1,beam,0,0,3.5,6,0,3.5,0.3,0.6,,คานชั้น 2\r\n';
