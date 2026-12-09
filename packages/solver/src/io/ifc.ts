// IFC4 (STEP physical file): structural members as extruded rectangles; reading beams/columns from BIM models
import type { Model } from '../types';
import { endsOf, ModelBuilder, type ImportResult } from './common';

type Arg = string | number | null | Arg[] | { ref: number } | { enum: string } | { str: string } | { typed: string; args: Arg[] };

function parseArgs(s: string): Arg[] {
  let i = 0;
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const val = (): Arg => {
    ws();
    const c = s[i];
    if (c === '(') {
      i++;
      const list: Arg[] = [];
      ws();
      if (s[i] === ')') { i++; return list; }
      for (;;) { list.push(val()); ws(); if (s[i] === ',') { i++; continue; } if (s[i] === ')') { i++; break; } throw new Error('IFC: bad list'); }
      return list;
    }
    if (c === "'") {
      let out = '';
      i++;
      for (;;) { if (s[i] === "'" && s[i + 1] === "'") { out += "'"; i += 2; continue; } if (s[i] === "'") { i++; break; } out += s[i++]; }
      return { str: out };
    }
    if (c === '#') { i++; const m = s.slice(i).match(/^\d+/)!; i += m[0].length; return { ref: Number(m[0]) }; }
    if (c === '.') { const m = s.slice(i).match(/^\.([A-Z0-9_]+)\./)!; i += m[0].length; return { enum: m[1] }; }
    if (c === '$' || c === '*') { i++; return null; }
    const tm = s.slice(i).match(/^([A-Z][A-Z0-9_]*)\s*\(/);
    if (tm) { i += tm[0].length - 1; const a = val() as Arg[]; return { typed: tm[1], args: a }; }
    const nm = s.slice(i).match(/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/);
    if (nm) { i += nm[0].length; return Number(nm[0]); }
    throw new Error(`IFC: unexpected "${s.slice(i, i + 12)}"`);
  };
  const v = val();
  return Array.isArray(v) ? v : [v];
}

type M4 = number[]; // row-major 3×4 [R | t]
const I4: M4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const mul = (A: M4, B: M4): M4 => {
  const o = new Array(12).fill(0);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) o[r * 4 + c] = A[r * 4] * B[c] + A[r * 4 + 1] * B[4 + c] + A[r * 4 + 2] * B[8 + c];
    o[r * 4 + 3] = A[r * 4] * B[3] + A[r * 4 + 1] * B[7] + A[r * 4 + 2] * B[11] + A[r * 4 + 3];
  }
  return o;
};
const apply = (A: M4, p: number[]) => [0, 1, 2].map((r) => A[r * 4] * p[0] + A[r * 4 + 1] * p[1] + A[r * 4 + 2] * p[2] + A[r * 4 + 3]);
const rot = (A: M4, v: number[]) => [0, 1, 2].map((r) => A[r * 4] * v[0] + A[r * 4 + 1] * v[1] + A[r * 4 + 2] * v[2]);
const nrm = (v: number[]) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return v.map((x) => x / l); };
const crs = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export function readIFC(text: string, fileName = 'IFC'): ImportResult {
  const B = new ModelBuilder(2e-3);
  const ents = new Map<number, { type: string; args: Arg[] }>();
  const data = text.slice(text.indexOf('DATA;') + 5);
  const re = /#(\d+)\s*=\s*([A-Z0-9_]+)\s*\(([\s\S]*?)\)\s*;(?=\s*(?:#\d+\s*=|ENDSEC))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(data))) {
    try { ents.set(Number(m[1]), { type: m[2], args: parseArgs(`(${m[3]})`) }); } catch { /* skip malformed entity */ }
  }
  let unit = 1;
  for (const e of ents.values()) {
    if (e.type === 'IFCSIUNIT' && (e.args[1] as { enum: string })?.enum === 'LENGTHUNIT') unit = (e.args[2] as { enum: string } | null)?.enum === 'MILLI' ? 0.001 : 1;
    if (e.type === 'IFCCONVERSIONBASEDUNIT' && (e.args[1] as { enum: string })?.enum === 'LENGTHUNIT' && /FOOT/i.test((e.args[2] as { str: string })?.str ?? '')) unit = 0.3048;
  }
  const get = (a: Arg) => (a && typeof a === 'object' && 'ref' in a ? ents.get(a.ref) : undefined);
  const coords = (a: Arg): number[] => { const e = get(a); return e ? (e.args[0] as number[]).map(Number) : [0, 0, 0]; };
  const axis2 = (a: Arg): M4 => {
    const e = get(a);
    if (!e) return I4;
    const loc = coords(e.args[0]).map((v) => v * unit);
    while (loc.length < 3) loc.push(0);
    if (e.type === 'IFCAXIS2PLACEMENT2D') { const x = e.args[1] ? nrm([...coords(e.args[1]), 0]) : [1, 0, 0]; return [x[0], -x[1], 0, loc[0], x[1], x[0], 0, loc[1], 0, 0, 1, 0]; }
    const z = e.args[1] ? nrm(coords(e.args[1])) : [0, 0, 1];
    let x = e.args[2] ? nrm(coords(e.args[2])) : Math.abs(z[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const y = nrm(crs(z, x));
    x = crs(y, z);
    return [x[0], y[0], z[0], loc[0], x[1], y[1], z[1], loc[1], x[2], y[2], z[2], loc[2]];
  };
  const placement = (a: Arg, depth = 0): M4 => {
    const e = get(a);
    if (!e || depth > 50) return I4;
    if (e.type !== 'IFCLOCALPLACEMENT') return I4;
    return mul(e.args[0] ? placement(e.args[0], depth + 1) : I4, axis2(e.args[1]));
  };
  const operator = (a: Arg): M4 => {
    const e = get(a);
    if (!e) return I4;
    const x = e.args[0] ? nrm(coords(e.args[0])) : [1, 0, 0];
    const y = e.args[1] ? nrm(coords(e.args[1])) : [0, 1, 0];
    const o = coords(e.args[2]).map((v) => v * unit);
    const s = typeof e.args[3] === 'number' ? e.args[3] : 1;
    const z = e.args[4] ? nrm(coords(e.args[4])) : crs(x, y);
    return [x[0] * s, y[0] * s, z[0] * s, o[0], x[1] * s, y[1] * s, z[1] * s, o[1], x[2] * s, y[2] * s, z[2] * s, o[2]];
  };
  /** Finds extruded solids under a representation, with the accumulated transform. */
  const solids = (item: Arg, T: M4, out: { T: M4; e: { type: string; args: Arg[] } }[], depth = 0) => {
    const e = get(item);
    if (!e || depth > 10) return;
    if (e.type === 'IFCEXTRUDEDAREASOLID') out.push({ T, e });
    else if (e.type === 'IFCMAPPEDITEM') {
      const map = get(e.args[0]);
      if (!map) return;
      const T2 = mul(mul(T, operator(e.args[1])), axis2(map.args[0]));
      const rep = get(map.args[1]);
      for (const it of (rep?.args[3] as Arg[]) ?? []) solids(it, T2, out, depth + 1);
    } else if (e.type === 'IFCBOOLEANCLIPPINGRESULT' || e.type === 'IFCBOOLEANRESULT') solids(e.args[1], T, out, depth + 1);
  };
  const storeys = [...ents.values()].filter((e) => e.type === 'IFCBUILDINGSTOREY').map((e) => {
    const pz = e.args[5] ? apply(placement(e.args[5]), [0, 0, 0])[2] : 0;
    const ez = typeof e.args[9] === 'number' ? e.args[9] * unit : 0;
    return { name: (e.args[2] as { str: string } | null)?.str ?? '', z: Math.abs(pz) > 1e-6 ? pz : ez };
  });
  const types = { IFCBEAM: 'beam', IFCBEAMSTANDARDCASE: 'beam', IFCCOLUMN: 'column', IFCCOLUMNSTANDARDCASE: 'column', IFCMEMBER: 'brace', IFCMEMBERSTANDARDCASE: 'brace' } as const;
  const raw: { name: string; kind: 'beam' | 'column' | 'brace'; a: number[]; b: number[]; bw: number; h: number }[] = [];
  const skipped: Record<string, number> = {};
  for (const [, e] of ents) {
    const kind = types[e.type as keyof typeof types];
    if (!kind) {
      if (/^IFC(SLAB|WALL|WALLSTANDARDCASE|FOOTING|PLATE|STAIR|RAMP|ROOF)$/.test(e.type)) skipped[e.type] = (skipped[e.type] ?? 0) + 1;
      continue;
    }
    const name = (e.args[2] as { str: string } | null)?.str ?? `${kind}`;
    const P = placement(e.args[5]);
    const pds = get(e.args[6]);
    const found: { T: M4; e: { type: string; args: Arg[] } }[] = [];
    for (const r of (pds?.args[2] as Arg[]) ?? []) for (const it of (get(r)?.args[3] as Arg[]) ?? []) solids(it, P, found);
    const s = found[0];
    if (!s) { skipped[`${e.type} (ไม่มีรูปทรงแบบ extrusion)`] = (skipped[`${e.type} (ไม่มีรูปทรงแบบ extrusion)`] ?? 0) + 1; continue; }
    const T = mul(s.T, axis2(s.e.args[1]));
    const prof = get(s.e.args[0]);
    const dir = coords(s.e.args[2]);
    const depth = Number(s.e.args[3]) * unit;
    let X = 0.3, Y = 0.3, c2 = [0, 0, 0];
    if (prof?.type === 'IFCRECTANGLEPROFILEDEF' || prof?.type === 'IFCRECTANGLEHOLLOWPROFILEDEF') {
      X = Number(prof.args[3]) * unit; Y = Number(prof.args[4]) * unit;
      if (prof.args[2]) c2 = apply(axis2(prof.args[2]), [0, 0, 0]);
    } else if (prof && prof.args.length >= 5 && typeof prof.args[3] === 'number') {
      X = Number(prof.args[3]) * unit; Y = Number(prof.args[4]) * unit;
      skipped[`หน้าตัด ${prof.type} ใช้สี่เหลี่ยมขนาดเท่าขอบนอก`] = (skipped[`หน้าตัด ${prof.type} ใช้สี่เหลี่ยมขนาดเท่าขอบนอก`] ?? 0) + 1;
    }
    const a = apply(T, c2), b = apply(T, [c2[0] + dir[0] * depth, c2[1] + dir[1] * depth, c2[2] + dir[2] * depth]);
    const ex = rot(T, [1, 0, 0]);
    const isVert = Math.abs(b[2] - a[2]) > 0.98 * Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    // h is the profile dimension closest to vertical for beams, along global X for columns
    const xFirst = isVert ? Math.abs(ex[0]) >= Math.abs(ex[1]) : Math.abs(ex[2]) >= 0.7;
    raw.push({ name, kind, a, b, h: xFirst ? X : Y, bw: xFirst ? Y : X });
  }
  // beams: centre line at the nearest storey level when the storey lies within the beam depth
  const lv = storeys.map((s) => s.z).sort((p, q) => p - q);
  for (const r of raw) {
    if (r.kind !== 'beam' || Math.abs(r.a[2] - r.b[2]) > 0.02) continue;
    const zc = (r.a[2] + r.b[2]) / 2;
    const near = lv.find((z) => z >= zc - r.h / 2 - 0.06 && z <= zc + r.h / 2 + 0.06);
    if (near !== undefined) { r.a[2] = near; r.b[2] = near; }
  }
  // snap beam ends that stop at column or beam faces onto the supporting axis
  const cols = raw.filter((r) => r.kind === 'column');
  let snapped = 0;
  for (const r of raw.filter((x) => x.kind !== 'column')) {
    for (const end of [r.a, r.b]) {
      let best: number[] | null = null, bd = Infinity;
      for (const c of cols) {
        const lo = Math.min(c.a[2], c.b[2]) - 0.05, hi = Math.max(c.a[2], c.b[2]) + 0.05;
        if (end[2] < lo || end[2] > hi) continue;
        const d = Math.hypot(end[0] - c.a[0], end[1] - c.a[1]);
        if (d <= Math.max(c.bw, c.h) / 2 + 0.06 && d < bd) { bd = d; best = [c.a[0], c.a[1], end[2]]; }
      }
      if (!best) {
        for (const o of raw) {
          if (o === r || o.kind !== 'beam' || Math.abs(o.a[2] - end[2]) > 0.06) continue;
          const d = [o.b[0] - o.a[0], o.b[1] - o.a[1]];
          const L2 = d[0] ** 2 + d[1] ** 2;
          if (L2 < 1e-6) continue;
          const t = ((end[0] - o.a[0]) * d[0] + (end[1] - o.a[1]) * d[1]) / L2;
          if (t <= 0.001 || t >= 0.999) continue;
          const px = o.a[0] + t * d[0], py = o.a[1] + t * d[1];
          const dist = Math.hypot(px - end[0], py - end[1]);
          if (dist <= o.bw / 2 + 0.06 && dist < bd) { bd = dist; best = [px, py, o.a[2]]; }
        }
      }
      if (best && bd > 1e-4) { end[0] = best[0]; end[1] = best[1]; end[2] = best[2]; snapped++; }
    }
  }
  let n = 0;
  for (const r of raw) {
    const [p, q] = r.kind === 'column' && r.a[2] > r.b[2] ? [r.b, r.a] : [r.a, r.b];
    if (Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 0.05) continue;
    const sec = B.rect(r.bw, r.h, undefined, r.kind === 'column' ? 'C' : 'B');
    B.member({ id: `${r.kind === 'column' ? 'C' : r.kind === 'beam' ? 'B' : 'M'}${++n}-${r.name.replace(/[^\w.-]+/g, '_').slice(0, 24)}`, i: B.node(p[0], p[1], p[2]), j: B.node(q[0], q[1], q[2]), section: sec, kind: r.kind });
  }
  B.splitInterior(2e-3);
  const zMin = Math.min(...B.nodes.map((x) => x.z));
  for (const mm of B.members) if (mm.kind === 'column') { const a = B.nodes.find((x) => x.id === mm.i)!; if (a.z - zMin < 1e-3) B.support(a.id, [true, true, true, true, true, true]); }
  if (lv.length) B.stories = storeys.sort((p, q) => p.z - q.z).map((s) => ({ name: s.name || `Z${s.z.toFixed(2)}`, z: s.z }));
  if (snapped) B.warnings.push(`ย้ายปลายคาน ${snapped} จุดจากผิวเสา/คานเข้าแกน เพื่อให้ต่อกัน`);
  for (const [k, v] of Object.entries(skipped)) B.warnings.push(`ข้าม ${k} ${v} ชิ้น`);
  B.warnings.push('IFC มีแต่รูปทรง: ไม่มีน้ำหนักบรรทุก ฐานเสาที่ระดับต่ำสุดเป็นจุดยึดแน่น ตรวจหน้าตัดและการต่อชิ้นส่วนก่อนใช้');
  const model = B.build(fileName.replace(/\.[^.]+$/, ''), 'IFC');
  return { model, warnings: B.warnings, summary: `${raw.length} ชิ้นส่วนโครงสร้าง (${raw.filter((r) => r.kind === 'column').length} เสา) · ${storeys.length} ชั้น` };
}

const IFC64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
function guid(seed: number): string {
  let s = '', x = (seed * 2654435761) >>> 0;
  for (let k = 0; k < 22; k++) { x = (x * 1103515245 + 12345 + k * 97) >>> 0; s += IFC64[k === 0 ? x % 4 : (x >>> 8) % 64]; }
  return s;
}
const f = (v: number) => { const r = Math.round(v * 1e6) / 1e6; return Number.isInteger(r) ? `${r}.` : String(r); };
const strq = (s: string) => `'${s.replace(/'/g, "''").replace(/[^\x20-\x7e]/g, (c) => `\\X2\\${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}\\X0\\`)}'`;

/** IFC4 file with columns, beams and members as extruded rectangles, grouped by storey. */
export function writeIFC(model: Model): string {
  let id = 0;
  const L: string[] = [];
  const e = (s: string) => { L.push(`#${++id}=${s};`); return `#${id}`; };
  const pt = (p: number[]) => e(`IFCCARTESIANPOINT((${p.map(f).join(',')}))`);
  const dir = (d: number[]) => e(`IFCDIRECTION((${d.map(f).join(',')}))`);
  const origin = pt([0, 0, 0]);
  const zAxis = dir([0, 0, 1]), xAxis = dir([1, 0, 0]);
  const world = e(`IFCAXIS2PLACEMENT3D(${origin},${zAxis},${xAxis})`);
  const ctx = e(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${world},$)`);
  const body = e(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${ctx},$,.MODEL_VIEW.,$)`);
  const units = e(`IFCUNITASSIGNMENT((${e('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)')},${e('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')}))`);
  const project = e(`IFCPROJECT('${guid(1)}',$,${strq(model.name)},$,$,$,$,(${ctx}),${units})`);
  const sitePl = e(`IFCLOCALPLACEMENT($,${world})`);
  const site = e(`IFCSITE('${guid(2)}',$,'Site',$,$,${sitePl},$,$,.ELEMENT.,$,$,$,$,$)`);
  const bldPl = e(`IFCLOCALPLACEMENT(${sitePl},${world})`);
  const bld = e(`IFCBUILDING('${guid(3)}',$,${strq(model.name)},$,$,${bldPl},$,$,.ELEMENT.,$,$,$)`);
  e(`IFCRELAGGREGATES('${guid(4)}',$,$,$,${project},(${site}))`);
  e(`IFCRELAGGREGATES('${guid(5)}',$,$,$,${site},(${bld}))`);
  const stories = model.meta?.stories?.length ? model.meta.stories : [{ name: 'Level 0', z: 0 }];
  const storeyRef = stories.map((s, k) => e(`IFCBUILDINGSTOREY('${guid(10 + k)}',$,${strq(s.name)},$,$,${e(`IFCLOCALPLACEMENT(${bldPl},${e(`IFCAXIS2PLACEMENT3D(${pt([0, 0, s.z])},$,$)`)})`)},$,$,.ELEMENT.,${f(s.z)})`));
  e(`IFCRELAGGREGATES('${guid(6)}',$,$,$,${bld},(${storeyRef.join(',')}))`);
  const mat = e(`IFCMATERIAL(${strq(model.materials[0]?.name ?? 'Concrete')},$,'Concrete')`);
  const contained = new Map<number, string[]>();
  const all: string[] = [];
  const profiles = new Map<string, string>();
  const p2 = e(`IFCAXIS2PLACEMENT2D(${e('IFCCARTESIANPOINT((0.,0.))')},$)`);
  model.members.forEach((m, k) => {
    const [a, b] = endsOf(model, m);
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(d[0], d[1], d[2]);
    if (len < 1e-6) return;
    const z = d.map((v) => v / len);
    const vertical = Math.abs(z[2]) > 0.999;
    const ref = vertical ? [1, 0, 0] : [0, 0, 1];
    const s = model.sections.find((x) => x.id === m.section);
    const r = s?.shape?.kind === 'rect' ? s.shape : { b: Math.sqrt(s?.A ?? 0.09), h: Math.sqrt(s?.A ?? 0.09) };
    const key = `${r.b}x${r.h}`;
    if (!profiles.has(key)) profiles.set(key, e(`IFCRECTANGLEPROFILEDEF(.AREA.,${strq(s?.name ?? key)},${p2},${f(r.h)},${f(r.b)})`));
    // beams: top of beam at the node level (centre line h/2 below), matching the drawing convention
    const shift = !vertical && m.kind !== 'column' ? (m.upturn ? r.h / 2 - 0.12 : -r.h / 2) : 0;
    const start = [a[0], a[1], a[2] + shift];
    const place = e(`IFCLOCALPLACEMENT(${bldPl},${e(`IFCAXIS2PLACEMENT3D(${pt(start)},${dir(z)},${dir(ref)})`)})`);
    const solid = e(`IFCEXTRUDEDAREASOLID(${profiles.get(key)},${e(`IFCAXIS2PLACEMENT3D(${origin},$,$)`)},${zAxis},${f(len)})`);
    const shape = e(`IFCPRODUCTDEFINITIONSHAPE($,$,(${e(`IFCSHAPEREPRESENTATION(${body},'Body','SweptSolid',(${solid}))`)}))`);
    const T = m.kind === 'column' ? 'IFCCOLUMN' : m.kind === 'brace' ? 'IFCMEMBER' : 'IFCBEAM';
    const P = m.kind === 'column' ? '.COLUMN.' : m.kind === 'brace' ? '.BRACE.' : '.BEAM.';
    const el = e(`${T}('${guid(1000 + k)}',$,${strq(m.id)},$,${strq(s?.name ?? '')},${place},${shape},${strq(m.id)},${P})`);
    all.push(el);
    const zz = Math.min(a[2], b[2]);
    let si = 0;
    stories.forEach((st, q) => { if (st.z <= zz + 1e-6) si = q; });
    if (m.kind !== 'column') stories.forEach((st, q) => { if (Math.abs(st.z - Math.max(a[2], b[2])) < 1e-4) si = q; });
    contained.set(si, [...(contained.get(si) ?? []), el]);
  });
  for (const [si, els] of contained) e(`IFCRELCONTAINEDINSPATIALSTRUCTURE('${guid(500 + si)}',$,$,$,(${els.join(',')}),${storeyRef[si]})`);
  if (all.length) e(`IFCRELASSOCIATESMATERIAL('${guid(7)}',$,$,$,(${all.join(',')}),${mat})`);
  const now = new Date().toISOString().slice(0, 19);
  return [
    'ISO-10303-21;', 'HEADER;', "FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');",
    `FILE_NAME(${strq(`${model.name}.ifc`)},'${now}',(''),(''),'UCC STRUCT','UCC STRUCT','');`, "FILE_SCHEMA(('IFC4'));", 'ENDSEC;', 'DATA;', ...L, 'ENDSEC;', 'END-ISO-10303-21;', '',
  ].join('\n');
}
