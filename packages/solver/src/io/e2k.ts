// ETABS text file (.e2k): plan points + line objects assigned per story
import type { LoadCase, Model } from '../types';
import { ascii, caseKind, isService, fmtN, matName, ModelBuilder, num, unitFactors, type ImportResult } from './common';

/** Splits an e2k line into tokens; "quoted text" is one token without quotes. */
export function tokens(line: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out.push(m[1] !== undefined ? m[1] : m[2]);
  return out;
}

/** Value after a keyword: kv(t, 'SECTION') → "B30x60" */
const kv = (t: string[], key: string) => {
  const i = t.findIndex((x, k) => k > 0 && x.toUpperCase() === key);
  return i > 0 ? t[i + 1] : undefined;
};

export function readE2K(text: string, fileName = 'ETABS'): ImportResult {
  const B = new ModelBuilder();
  let f = 1, l = 1;
  const storiesTop: { name: string; h?: number; elev?: number }[] = [];
  const gridX: { label: string; x: number }[] = [], gridY: { label: string; y: number }[] = [];
  const points = new Map<string, [number, number]>();
  const lines = new Map<string, { type: string; p1: string; p2: string; n: number }>();
  const sections = new Map<string, { b?: number; d?: number; shape: string }>();
  const lineAssign: { line: string; story: string; section?: string; release?: string; ang?: number }[] = [];
  const pointAssign: { p: string; story: string; restraint?: string }[] = [];
  const lineLoads: string[][] = [], pointLoads: string[][] = [];
  const combos = new Map<string, Record<string, number>>();
  const caseToPat = new Map<string, string>();
  let areas = 0, matSet = false;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('$')) continue;
    const t = tokens(line);
    const rec = t[0].toUpperCase();
    switch (rec) {
      case 'UNITS': ({ f, l } = unitFactors(t[1] ?? 'KN', t[2] ?? 'M')); break;
      case 'STORY': storiesTop.push({ name: t[1], h: kv(t, 'HEIGHT') !== undefined ? num(kv(t, 'HEIGHT')) * l : undefined, elev: kv(t, 'ELEV') !== undefined ? num(kv(t, 'ELEV')) * l : undefined }); break;
      case 'GRID': {
        const dir = (kv(t, 'DIR') ?? '').toUpperCase(), c = num(kv(t, 'COORD')) * l, label = kv(t, 'LABEL') ?? '';
        if (dir === 'X') gridX.push({ label, x: c }); else if (dir === 'Y') gridY.push({ label, y: c });
        break;
      }
      case 'MATERIAL': {
        if (matSet && t[1] !== B.material.name) break;
        B.material.name = t[1];
        const E = kv(t, 'E'), fc = kv(t, 'FC'), w = kv(t, 'WEIGHTPERVOLUME');
        if (E) { B.material.E = num(E) * f / (l * l); B.material.G = B.material.E / 2.4; matSet = true; }
        if (fc) B.material.fc = (num(fc) * f) / (l * l) / 1000;
        if (w) B.material.gamma = (num(w) * f) / l ** 3;
        break;
      }
      case 'FRAMESECTION': {
        const d = kv(t, 'D'), b = kv(t, 'B');
        sections.set(t[1], { shape: kv(t, 'SHAPE') ?? '', d: d ? num(d) * l : undefined, b: b ? num(b) * l : undefined });
        break;
      }
      case 'POINT': points.set(t[1], [num(t[2]) * l, num(t[3]) * l]); break;
      case 'LINE': lines.set(t[1], { type: (t[2] ?? '').toUpperCase(), p1: t[3], p2: t[4], n: num(t[5]) }); break;
      case 'AREA': areas++; break;
      case 'POINTASSIGN': pointAssign.push({ p: t[1], story: t[2], restraint: kv(t, 'RESTRAINT') }); break;
      case 'LINEASSIGN': lineAssign.push({ line: t[1], story: t[2], section: kv(t, 'SECTION'), release: kv(t, 'RELEASE'), ang: kv(t, 'ANG') ? num(kv(t, 'ANG')) : undefined }); break;
      case 'LOADPATTERN': B.addCase({ id: t[1], name: t[1], kind: caseKind(kv(t, 'TYPE') ?? t[1]), selfWeight: num(kv(t, 'SELFWEIGHT')) || undefined }); break;
      case 'LOADCASE': { const p = kv(t, 'LOADPAT'); if (p && !caseToPat.has(t[1])) caseToPat.set(t[1], p); break; }
      case 'LINELOAD': lineLoads.push(t); break;
      case 'POINTLOAD': pointLoads.push(t); break;
      case 'COMBO': {
        const c = kv(t, 'LOADCASE') ?? kv(t, 'LOADCOMBO');
        if (!combos.has(t[1])) combos.set(t[1], {});
        if (c && kv(t, 'LOADCASE')) combos.get(t[1])![c] = (combos.get(t[1])![c] ?? 0) + num(kv(t, 'SF'), 1);
        else if (c) B.warnings.push(`combo ${t[1]} อ้างถึง combo ${c} ซ้อนกัน ยังไม่รองรับ`);
        break;
      }
    }
  }
  // story elevations from the bottom
  const bottom = [...storiesTop].reverse();
  const elev = new Map<string, number>();
  let z = bottom[0]?.elev ?? 0;
  bottom.forEach((s, k) => { if (k === 0) z = s.elev ?? 0; else z += s.h ?? 0; elev.set(s.name, z); });
  const order = bottom.map((s) => s.name);
  if (order.length) B.stories = order.map((name) => ({ name, z: elev.get(name)! }));
  if (gridX.length && gridY.length) B.grids = { x: gridX.sort((a, b) => a.x - b.x), y: gridY.sort((a, b) => a.y - b.y) };

  const secId = new Map<string, string>();
  const secOf = (name?: string) => {
    if (!name) return B.sections[0]?.id ?? B.rect(0.3, 0.6);
    if (secId.has(name)) return secId.get(name)!;
    const s = sections.get(name);
    let id: string;
    if (s?.b && s.d) id = B.rect(s.b, s.d, name);
    else { id = B.rect(0.3, 0.6, name); B.warnings.push(`หน้าตัด ${name} (${s?.shape ?? 'ไม่พบ'}) ไม่ใช่สี่เหลี่ยมคอนกรีต ใช้ 30×60 ชั่วคราว`); }
    secId.set(name, id);
    return id;
  };
  const nodeAt = (p: string, story: string) => {
    const xy = points.get(p), zz = elev.get(story);
    if (!xy || zz === undefined) return null;
    return B.node(xy[0], xy[1], zz, `${p}-${story}`);
  };
  const memberOf = new Map<string, string>();
  for (const a of lineAssign) {
    const ln = lines.get(a.line);
    if (!ln) continue;
    let i: string | null, j: string | null, kind: 'beam' | 'column' | 'brace';
    if (ln.type === 'COLUMN') {
      const k = order.indexOf(a.story);
      const below = order[k - Math.max(1, ln.n)];
      if (k < 0 || !below) { B.warnings.push(`เสา ${a.line} ชั้น ${a.story}: ไม่พบชั้นล่าง`); continue; }
      i = nodeAt(ln.p1, below); j = nodeAt(ln.p2, a.story); kind = 'column';
    } else if (ln.type === 'BEAM') {
      i = nodeAt(ln.p1, a.story); j = nodeAt(ln.p2, a.story); kind = 'beam';
    } else {
      const k = order.indexOf(a.story);
      const below = order[k - ln.n] ?? a.story;
      i = nodeAt(ln.p1, below); j = nodeAt(ln.p2, a.story); kind = 'brace';
    }
    if (!i || !j) { B.warnings.push(`ชิ้นส่วน ${a.line} ชั้น ${a.story}: ไม่พบจุด`); continue; }
    const rel = (a.release ?? '').toUpperCase().split(/\s+/);
    const id = B.member({
      id: `${a.line}-${a.story}`, i, j, section: secOf(a.section), kind, angle: a.ang || undefined,
      releases: rel.length > 1 || rel[0] ? { i: { T: rel.includes('TI'), M2: rel.includes('M2I'), M3: rel.includes('M3I') }, j: { T: rel.includes('TJ'), M2: rel.includes('M2J'), M3: rel.includes('M3J') } } : undefined,
    });
    memberOf.set(`${a.line}|${a.story}`, id);
  }
  for (const a of pointAssign) {
    if (!a.restraint) continue;
    const n = nodeAt(a.p, a.story);
    const r = a.restraint.toUpperCase().split(/\s+/);
    if (n) B.support(n, ['UX', 'UY', 'UZ', 'RX', 'RY', 'RZ'].map((k) => r.includes(k)) as [boolean, boolean, boolean, boolean, boolean, boolean]);
  }
  const caseId = (c: string) => { if (!B.cases.some((x) => x.id === c)) B.addCase({ id: c, name: c, kind: caseKind(c) }); return c; };
  for (const t of lineLoads) {
    const m = memberOf.get(`${t[1]}|${t[2]}`);
    if (!m) continue;
    const type = (kv(t, 'TYPE') ?? '').toUpperCase(), dir = (kv(t, 'DIR') ?? 'GRAV').toUpperCase(), lc = caseId(kv(t, 'LC') ?? 'DL');
    const d = dir === 'GRAV' ? 'GZ' : dir === 'X' ? 'GX' : dir === 'Y' ? 'GY' : dir === 'Z' ? 'GZ' : null;
    const s = dir === 'GRAV' ? -1 : 1;
    if (!d) { B.warnings.push(`น้ำหนักบน ${t[1]} ทิศ ${dir} ยังไม่รองรับ`); continue; }
    if (type === 'UNIFF') B.memberLoads.push({ case: lc, member: m, dir: d, w: (s * num(kv(t, 'FVAL')) * f) / l });
    else if (type === 'TRAPF') B.memberLoads.push({ case: lc, member: m, dir: d, w: (s * num(kv(t, 'FSTART')) * f) / l, w2: (s * num(kv(t, 'FEND')) * f) / l, a: num(kv(t, 'RDSTART'), 0), b: num(kv(t, 'RDEND'), 1) });
    else B.warnings.push(`น้ำหนักบน ${t[1]} แบบ ${type} ยังไม่รองรับ`);
  }
  for (const t of pointLoads) {
    const n = nodeAt(t[1], t[2]);
    if (!n) continue;
    B.nodalLoads.push({ case: caseId(kv(t, 'LC') ?? 'DL'), node: n, F: [num(kv(t, 'FX')) * f, num(kv(t, 'FY')) * f, num(kv(t, 'FZ')) * f, num(kv(t, 'MX')) * f * l, num(kv(t, 'MY')) * f * l, num(kv(t, 'MZ')) * f * l] });
  }
  for (const [name, fac] of combos) {
    const factors: Record<string, number> = {};
    for (const [c, v] of Object.entries(fac)) { const p = caseToPat.get(c) ?? c; factors[p] = (factors[p] ?? 0) + v; }
    if (Object.keys(factors).length) B.combos.push({ id: name, name, factors, kind: isService(name) ? 'service' : 'strength' });
  }
  if (areas) B.warnings.push(`ข้ามพื้นและผนัง (area) ${areas} ชิ้น: น้ำหนักที่ใส่บนพื้นใน ETABS จะไม่ตามมา ต้องใส่น้ำหนักบนคานเอง`);
  const model = B.build(fileName.replace(/\.[^.]+$/, ''), 'ETABS');
  return { model, warnings: B.warnings, summary: `${order.length} ชั้น · ${points.size} จุดในแปลน · ${model.members.length} ชิ้นส่วน · ${model.cases.length} load pattern` };
}

const PAT: Record<LoadCase['kind'], string> = { dead: 'Dead', superdead: 'Super Dead', live: 'Live', wind: 'Wind', seismic: 'Seismic', other: 'Other' };
const Q = (s: string) => `"${s.replace(/"/g, "'")}"`;

/** ETABS text file in kN, m. Nodes must sit on story levels; members that cannot be placed are listed in the warnings. */
export function writeE2K(model: Model): { text: string; warnings: string[] } {
  const warnings: string[] = [];
  const zs = [...new Set(model.nodes.map((n) => Math.round(n.z * 1e4) / 1e4))].sort((a, b) => a - b);
  const stories = model.meta?.stories?.length ? model.meta.stories : zs.map((z, k) => ({ name: k === 0 ? 'Base' : `Story${k}`, z }));
  const storyAt = (z: number) => stories.find((s) => Math.abs(s.z - z) < 1e-4)?.name;
  const plan = new Map<string, string>();
  const planOf = (x: number, y: number) => {
    const k = `${Math.round(x * 1e4)}|${Math.round(y * 1e4)}`;
    if (!plan.has(k)) plan.set(k, String(plan.size + 1));
    return plan.get(k)!;
  };
  const N = new Map(model.nodes.map((n) => [n.id, n]));
  const lineDefs = new Map<string, { label: string; type: string; p1: string; p2: string; n: number }>();
  const assigns: string[] = [];
  const memberLine = new Map<string, { label: string; story: string; rev: boolean }>();
  let nb = 0, nc = 0;
  for (const m of model.members) {
    const a = N.get(m.i)!, b = N.get(m.j)!;
    const sa = storyAt(a.z), sb = storyAt(b.z);
    if (!sa || !sb) { warnings.push(`${m.id}: ปลายไม่อยู่ที่ระดับชั้น จึงไม่ได้ส่งออก`); continue; }
    const pa = planOf(a.x, a.y), pb = planOf(b.x, b.y);
    let key: string, def: { type: string; p1: string; p2: string; n: number }, story: string;
    if (pa === pb && sa !== sb) {
      const lo = a.z < b.z ? sa : sb, hi = a.z < b.z ? sb : sa;
      const n = stories.findIndex((s) => s.name === hi) - stories.findIndex((s) => s.name === lo);
      key = `C|${pa}|${n}`; def = { type: 'COLUMN', p1: pa, p2: pa, n }; story = hi;
    } else if (sa === sb) {
      const [p1, p2] = [pa, pb].sort();
      key = `B|${p1}|${p2}`; def = { type: 'BEAM', p1: pa, p2: pb, n: 0 }; story = sa;
    } else { warnings.push(`${m.id}: ชิ้นส่วนเอียงข้ามชั้น ยังไม่ส่งออก`); continue; }
    if (!lineDefs.has(key)) lineDefs.set(key, { label: def.type === 'COLUMN' ? `C${++nc}` : `B${++nb}`, ...def });
    const ld = lineDefs.get(key)!;
    const rev = ld.type === 'BEAM' && ld.p1 !== pa;
    memberLine.set(m.id, { label: ld.label, story, rev });
    const r = m.releases ? (rev ? { i: m.releases.j, j: m.releases.i } : m.releases) : undefined;
    const rel = r ? [r.i?.T && 'TI', r.i?.M2 && 'M2I', r.i?.M3 && 'M3I', r.j?.T && 'TJ', r.j?.M2 && 'M2J', r.j?.M3 && 'M3J'].filter(Boolean).join(' ') : '';
    assigns.push(`  LINEASSIGN  ${Q(ld.label)}  ${Q(story)}  SECTION ${Q(m.section)}${m.angle ? `  ANG ${fmtN(m.angle)}` : ''}${rel ? `  RELEASE ${Q(rel)}` : ''}`);
    if (m.offset) warnings.push(`${m.id}: คานลดระดับส่งออกเป็นคานที่ระดับพื้น (ตั้ง insertion point ใน ETABS อีกครั้ง)`);
  }
  const mat = { ...model.materials[0], id: matName(model.materials[0]) };
  const out: string[] = [];
  out.push(`$ File exported by UCC STRUCT ${new Date().toISOString().slice(0, 10)}`, '');
  out.push('$ PROGRAM INFORMATION', '  PROGRAM  "ETABS"  VERSION "21.0.0"', '');
  out.push('$ CONTROLS', '  UNITS  "KN"  "M"  "C"', `  TITLE2  ${Q(ascii(model.name, 'UCC STRUCT model'))}`, '');
  out.push('$ STORIES - IN SEQUENCE FROM TOP');
  for (let k = stories.length - 1; k >= 1; k--) out.push(`  STORY ${Q(stories[k].name)}  HEIGHT ${fmtN(stories[k].z - stories[k - 1].z)}${k === stories.length - 1 ? '  MASTERSTORY "Yes"' : ''}`);
  out.push(`  STORY ${Q(stories[0].name)}  ELEV ${fmtN(stories[0].z)}`, '');
  const gx = model.meta?.gridX, gy = model.meta?.gridY;
  if (gx?.length && gy?.length) {
    out.push('$ GRIDS', '  GRIDSYSTEM "G1"  TYPE "CARTESIAN"  BUBBLESIZE 1.25');
    for (const g of gx) out.push(`  GRID "G1"  LABEL ${Q(g.label)}  DIR "X"  COORD ${fmtN(g.x)}  VISIBLE "Yes"  BUBBLELOC "End"`);
    for (const g of gy) out.push(`  GRID "G1"  LABEL ${Q(g.label)}  DIR "Y"  COORD ${fmtN(g.y)}  VISIBLE "Yes"  BUBBLELOC "Start"`);
    out.push('');
  }
  out.push('$ MATERIAL PROPERTIES',
    `  MATERIAL  ${Q(mat.id)}  TYPE "Concrete"  WEIGHTPERVOLUME ${fmtN(mat.gamma)}`,
    `  MATERIAL  ${Q(mat.id)}  SYMTYPE "Isotropic"  E ${fmtN(mat.E)}  U 0.2  A 9.9E-06`,
    `  MATERIAL  ${Q(mat.id)}  FC ${fmtN((mat.fc ?? 24) * 1000)}`, '');
  out.push('$ FRAME SECTIONS');
  for (const s of model.sections) {
    const r = s.shape?.kind === 'rect' ? s.shape : { b: Math.sqrt(s.A), h: Math.sqrt(s.A) };
    out.push(`  FRAMESECTION  ${Q(s.id)}  MATERIAL ${Q(mat.id)}  SHAPE "Concrete Rectangular"  D ${fmtN(r.h)}  B ${fmtN(r.b)}`);
  }
  out.push('');
  const dia = model.diaphragms ?? [];
  if (dia.length) { out.push('$ DIAPHRAGM NAMES', ...dia.map((d) => `  DIAPHRAGM ${Q(d.id)}  TYPE RIGID`), ''); }
  out.push('$ POINT COORDINATES');
  for (const [k, label] of plan) { const [x, y] = k.split('|').map((v) => Number(v) / 1e4); out.push(`  POINT ${Q(label)}  ${fmtN(x)} ${fmtN(y)}`); }
  out.push('', '$ LINE CONNECTIVITIES');
  for (const d of lineDefs.values()) out.push(`  LINE  ${Q(d.label)}  ${d.type}  ${Q(d.p1)}  ${Q(d.p2)}  ${d.n}`);
  out.push('', '$ POINT ASSIGNS');
  for (const s of model.supports) {
    const n = N.get(s.node)!, st = storyAt(n.z);
    if (!st) continue;
    const r = ['UX', 'UY', 'UZ', 'RX', 'RY', 'RZ'].filter((_, k) => s.fix[k]).join(' ');
    out.push(`  POINTASSIGN  ${Q(planOf(n.x, n.y))}  ${Q(st)}  RESTRAINT ${Q(r)}`);
  }
  for (const d of dia) for (const id of d.nodes) {
    const n = N.get(id);
    const st = n && storyAt(n.z);
    if (n && st) out.push(`  POINTASSIGN  ${Q(planOf(n.x, n.y))}  ${Q(st)}  DIAPH ${Q(d.id)}`);
  }
  out.push('', '$ LINE ASSIGNS', ...assigns, '');
  out.push('$ LOAD PATTERNS', ...model.cases.map((c) => `  LOADPATTERN ${Q(c.id)}  TYPE  ${Q(PAT[c.kind])}  SELFWEIGHT  ${fmtN(c.selfWeight ?? 0)}`), '');
  out.push('$ POINT OBJECT LOADS');
  for (const l of model.nodalLoads) {
    const n = N.get(l.node)!, st = storyAt(n.z);
    if (!st) continue;
    out.push(`  POINTLOAD  ${Q(planOf(n.x, n.y))}  ${Q(st)}  TYPE "FORCE"  LC ${Q(l.case)}  FX ${fmtN(l.F[0])}  FY ${fmtN(l.F[1])}  FZ ${fmtN(l.F[2])}  MX ${fmtN(l.F[3])}  MY ${fmtN(l.F[4])}  MZ ${fmtN(l.F[5])}`);
  }
  out.push('', '$ FRAME OBJECT LOADS');
  for (const l of model.memberLoads) {
    const ml = memberLine.get(l.member);
    if (!ml) continue;
    if (l.dir !== 'GZ' && l.dir !== 'GX' && l.dir !== 'GY') { warnings.push(`น้ำหนักทิศ ${l.dir} บน ${l.member} ยังไม่ส่งออกไป ETABS`); continue; }
    const dir = l.dir === 'GZ' ? 'GRAV' : l.dir[1], s = l.dir === 'GZ' ? -1 : 1;
    let w1 = s * l.w, w2 = s * (l.w2 ?? l.w), a = l.a ?? 0, b = l.b ?? 1;
    if (ml.rev) { [w1, w2] = [w2, w1]; [a, b] = [1 - b, 1 - a]; }
    if (a === 0 && b === 1 && w1 === w2) out.push(`  LINELOAD  ${Q(ml.label)}  ${Q(ml.story)}  TYPE "UNIFF"  DIR ${Q(dir)}  LC ${Q(l.case)}  FVAL ${fmtN(w1)}`);
    else out.push(`  LINELOAD  ${Q(ml.label)}  ${Q(ml.story)}  TYPE "TRAPF"  DIR ${Q(dir)}  LC ${Q(l.case)}  FSTART ${fmtN(w1)}  FEND ${fmtN(w2)}  RDSTART ${fmtN(a)}  RDEND ${fmtN(b)}`);
  }
  out.push('', '$ LOAD CASES');
  for (const c of model.cases) out.push(`  LOADCASE ${Q(c.id)}  TYPE  "Linear Static"  INITCOND  "PRESET"`, `  LOADCASE ${Q(c.id)}  LOADPAT  ${Q(c.id)}  SF  1`);
  out.push('', '$ LOAD COMBINATIONS');
  for (const c of model.combos) {
    out.push(`  COMBO ${Q(c.id)}  TYPE "Linear Add"`, `  COMBO ${Q(c.id)}  DESIGN "Concrete"  COMBOTYPE ${Q(c.kind === 'service' ? 'Service' : 'Strength')}`);
    for (const [k, v] of Object.entries(c.factors)) out.push(`  COMBO ${Q(c.id)}  LOADCASE ${Q(k)}  SF ${fmtN(v)}`);
  }
  out.push('', '  END', '$ END OF MODEL FILE', '');
  return { text: out.join('\r\n'), warnings };
}
