// SAP2000 / CSiBridge text database tables (.s2k, .$2k, .b2k, .$br)
import type { LoadCase, Model } from '../types';
import { ascii, caseKind, isService, fmtN, matName, ModelBuilder, num, numbering, rectOf, unitFactors, type ImportResult } from './common';

type Row = Record<string, string>;

/** Splits a table data line into Key=Value pairs; values may be "quoted with spaces". */
function pairs(line: string): Row {
  const out: Row = {};
  const re = /([A-Za-z0-9_]+)=("([^"]*)"|\S*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out[m[1]] = m[3] !== undefined ? m[3] : m[2];
  return out;
}

export function parseTables(text: string): Map<string, Row[]> {
  const tables = new Map<string, Row[]>();
  let cur: Row[] | null = null;
  let buf = '';
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.replace(/\s+$/, '');
    if (buf) { line = buf + ' ' + line.trim(); buf = ''; }
    if (/\s_$/.test(line)) { buf = line.slice(0, -1); continue; }
    const t = line.match(/^\s*TABLE:\s*"([^"]+)"/i);
    if (t) {
      const name = t[1].toUpperCase();
      cur = tables.get(name) ?? [];
      tables.set(name, cur);
      continue;
    }
    if (/^\s*END TABLE DATA/i.test(line)) break;
    if (!cur || !line.trim() || line.trim().startsWith('$')) continue;
    const row = pairs(line);
    if (Object.keys(row).length) cur.push(row);
  }
  return tables;
}

const yes = (v?: string) => /^(yes|true|1)$/i.test(v ?? '');

export function readS2K(text: string, fileName = 'SAP2000'): ImportResult {
  const T = parseTables(text);
  const get = (n: string) => T.get(n) ?? [];
  const B = new ModelBuilder();
  const ctl = get('PROGRAM CONTROL')[0] ?? {};
  const [fu = 'KN', lu = 'm'] = (ctl.CurrUnits ?? 'KN, m, C').split(',').map((s) => s.trim());
  const { f, l, known } = unitFactors(fu, lu);
  if (!known) B.warnings.push(`ไม่รู้จักหน่วย "${ctl.CurrUnits}" จึงถือเป็น kN, m`);
  const fl = f / l; // force per length
  const stress = f / (l * l);

  // materials (first concrete-like material becomes the model material)
  const m2 = get('MATERIAL PROPERTIES 02 - BASIC MECHANICAL PROPERTIES');
  const m3 = get('MATERIAL PROPERTIES 03B - CONCRETE DATA');
  const mats = new Map<string, { E: number; G: number; gamma: number; fc?: number }>();
  for (const r of m2) {
    const E = num(r.E1) * stress;
    mats.set(r.Material, { E, G: r.G12 ? num(r.G12) * stress : E / 2.4, gamma: num(r.UnitWeight) * f / l ** 3 });
  }
  for (const r of m3) { const x = mats.get(r.Material); if (x) x.fc = (num(r.Fc) * stress) / 1000; }
  const firstConc = m3[0]?.Material ?? m2[0]?.Material;
  if (firstConc && mats.get(firstConc)) {
    const x = mats.get(firstConc)!;
    B.material = { ...B.material, id: 'C', name: firstConc, E: x.E, G: x.G, gamma: x.gamma || 24, fc: x.fc ?? 24 };
  }
  if (mats.size > 1) B.warnings.push(`ไฟล์มีวัสดุ ${mats.size} ชนิด ใช้ ${firstConc} กับทุกชิ้นส่วน`);

  // sections
  const secMap = new Map<string, string>();
  for (const r of get('FRAME SECTION PROPERTIES 01 - GENERAL')) {
    const name = r.SectionName;
    void ascii;
    if (/rect/i.test(r.Shape ?? '') && r.t3 && r.t2) secMap.set(name, B.rect(num(r.t2) * l, num(r.t3) * l, name));
    else {
      secMap.set(name, B.general(name, { A: num(r.Area) * l * l, I33: num(r.I33) * l ** 4, I22: num(r.I22) * l ** 4, J: num(r.TorsConst) * l ** 4 }));
      B.warnings.push(`หน้าตัด ${name} (${r.Shape}) ไม่ใช่สี่เหลี่ยม: วิเคราะห์ได้ แต่ไม่ออกแบบเหล็กเสริม`);
    }
  }

  // joints
  const jid = new Map<string, string>();
  for (const r of get('JOINT COORDINATES')) {
    const x = num(r.GlobalX ?? r.XorR) * l, y = num(r.GlobalY ?? r.Y) * l, z = num(r.GlobalZ ?? r.Z) * l;
    jid.set(r.Joint, B.node(x, y, z, r.Joint));
  }
  for (const r of get('JOINT RESTRAINT ASSIGNMENTS')) {
    const n = jid.get(r.Joint);
    if (n) B.support(n, [yes(r.U1), yes(r.U2), yes(r.U3), yes(r.R1), yes(r.R2), yes(r.R3)]);
  }

  // frames
  const conn = get('CONNECTIVITY - FRAME').length ? get('CONNECTIVITY - FRAME') : get('CONNECTIVITY - FRAME/CABLE');
  const fsec = new Map(get('FRAME SECTION ASSIGNMENTS').map((r) => [r.Frame, r.AnalSect ?? r.DesignSect]));
  const fid = new Map<string, string>();
  for (const r of conn) {
    const i = jid.get(r.JointI), j = jid.get(r.JointJ);
    if (!i || !j) { B.warnings.push(`ชิ้นส่วน ${r.Frame}: ไม่พบ joint`); continue; }
    const s = secMap.get(fsec.get(r.Frame) ?? '') ?? B.sections[0]?.id ?? B.rect(0.3, 0.6);
    fid.set(r.Frame, B.member({ id: r.Frame, i, j, section: s }));
  }
  const memOf = (k: string) => B.members.find((m) => m.id === fid.get(k));
  for (const r of get('FRAME RELEASE ASSIGNMENTS 1 - GENERAL')) {
    const m = memOf(r.Frame);
    if (!m) continue;
    m.releases = { i: { T: yes(r.TI), M2: yes(r.M2I), M3: yes(r.M3I) }, j: { T: yes(r.TJ), M2: yes(r.M2J), M3: yes(r.M3J) } };
    if (yes(r.PI) || yes(r.PJ) || yes(r.V2I) || yes(r.V2J) || yes(r.V3I) || yes(r.V3J)) B.warnings.push(`ชิ้นส่วน ${r.Frame}: ปลดแรงตามแกนหรือแรงเฉือน ยังไม่รองรับ จึงละไว้`);
  }
  for (const r of get('FRAME LOCAL AXES ASSIGNMENTS 1 - TYPICAL')) { const m = memOf(r.Frame); if (m && num(r.Angle)) m.angle = num(r.Angle); }
  for (const r of get('FRAME INSERTION POINT ASSIGNMENTS')) {
    const m = memOf(r.Frame);
    if (!m) continue;
    if (r.CoordSys && !/global/i.test(r.CoordSys)) { B.warnings.push(`ชิ้นส่วน ${r.Frame}: offset ในแกน local ยังไม่รองรับ`); continue; }
    const oi: [number, number, number] = [num(r.Offset1I) * l, num(r.Offset2I) * l, num(r.Offset3I) * l];
    const oj: [number, number, number] = [num(r.Offset1J) * l, num(r.Offset2J) * l, num(r.Offset3J) * l];
    if ([...oi, ...oj].some((v) => v !== 0)) m.offset = { i: oi, j: oj };
  }

  // load patterns and loads
  const patType = new Map<string, string>();
  for (const r of get('LOAD PATTERN DEFINITIONS')) {
    patType.set(r.LoadPat, r.DesignType ?? '');
    B.addCase({ id: r.LoadPat, name: r.LoadPat, kind: caseKind(r.DesignType ?? r.LoadPat), selfWeight: num(r.SelfWtMult) || undefined });
  }
  const caseOf = (p: string) => { if (!B.cases.some((c) => c.id === p)) B.addCase({ id: p, name: p, kind: caseKind(p) }); return p; };
  for (const r of get('JOINT LOADS - FORCE')) {
    const n = jid.get(r.Joint);
    if (!n) continue;
    B.nodalLoads.push({ case: caseOf(r.LoadPat), node: n, F: [num(r.F1) * f, num(r.F2) * f, num(r.F3) * f, num(r.M1) * f * l, num(r.M2) * f * l, num(r.M3) * f * l] });
  }
  for (const r of get('FRAME LOADS - DISTRIBUTED')) {
    const m = memOf(r.Frame);
    if (!m) continue;
    const moment = /moment/i.test(r.Type ?? 'Force');
    const dir = (r.Dir ?? '').toLowerCase();
    const local = /local/i.test(r.CoordSys ?? '') || /^[123]$/.test(dir);
    let d: 'GX' | 'GY' | 'GZ' | 'L1' | 'L2' | 'L3' | 'T' | null = null, s = 1;
    if (moment) { if (dir === '1') d = 'T'; }
    else if (dir.startsWith('grav')) { d = 'GZ'; s = -1; }
    else if (local) d = dir === '1' ? 'L1' : dir === '2' ? 'L2' : dir === '3' ? 'L3' : null;
    else if (dir.startsWith('x')) d = 'GX';
    else if (dir.startsWith('y')) d = 'GY';
    else if (dir.startsWith('z')) d = 'GZ';
    if (!d) { B.warnings.push(`น้ำหนักบนชิ้นส่วน ${r.Frame} ทิศ ${r.Dir} (${r.Type}) ยังไม่รองรับ`); continue; }
    if (/proj/i.test(dir)) B.warnings.push(`น้ำหนักแบบ projected บน ${r.Frame} ใช้เป็นน้ำหนักตามความยาวชิ้นส่วน`);
    const scale = moment ? f : fl;
    const rel = !/abs/i.test(r.DistType ?? 'RelDist');
    const L = (() => { const a = B.nodes.find((n) => n.id === m.i)!, b = B.nodes.find((n) => n.id === m.j)!; return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z); })();
    const a = rel ? num(r.RelDistA, 0) : (num(r.AbsDistA) * l) / L, b = rel ? num(r.RelDistB, 1) : (num(r.AbsDistB) * l) / L;
    B.memberLoads.push({ case: caseOf(r.LoadPat), member: m.id, dir: d, w: s * num(r.FOverLA ?? r.MOverLA) * scale, w2: s * num(r.FOverLB ?? r.MOverLB) * scale, a, b });
  }
  if (get('FRAME LOADS - POINT').length) B.warnings.push(`ข้ามแรงจุดบนชิ้นส่วน ${get('FRAME LOADS - POINT').length} รายการ (ยังไม่รองรับ แบ่งชิ้นส่วนแล้วใส่เป็นแรงที่ node แทน)`);

  // combinations: SAP combos refer to load cases, which usually share the pattern's name
  const caseToPattern = new Map<string, string>();
  for (const r of get('CASE - STATIC 1 - LOAD ASSIGNMENTS')) if (/pattern/i.test(r.LoadType ?? 'Load pattern') && !caseToPattern.has(r.Case)) caseToPattern.set(r.Case, r.LoadName);
  const combos = new Map<string, { factors: Record<string, number>; kind: 'strength' | 'service' }>();
  for (const r of get('COMBINATION DEFINITIONS')) {
    const name = r.ComboName;
    if (!combos.has(name)) combos.set(name, { factors: {}, kind: isService(name) ? 'service' : 'strength' });
    if (r.ComboType && !/linear/i.test(r.ComboType) && Object.keys(combos.get(name)!.factors).length === 0) B.warnings.push(`combo ${name} เป็นแบบ ${r.ComboType} อ่านเป็นการบวกเชิงเส้น`);
    const c = r.CaseName;
    if (!c) continue;
    const pat = caseToPattern.get(c) ?? c;
    combos.get(name)!.factors[pat] = (combos.get(name)!.factors[pat] ?? 0) + num(r.ScaleFactor, 1);
  }
  for (const [name, c] of combos) B.combos.push({ id: name, name, factors: c.factors, kind: c.kind });

  for (const r of get('GROUPS 2 - ASSIGNMENTS')) {
    if (!/frame/i.test(r.ObjectType ?? '') || /^all$/i.test(r.GroupName)) continue;
    const m = memOf(r.ObjectLabel);
    if (!m) continue;
    let g = B.groups.find((x) => x.name === r.GroupName);
    if (!g) { g = { name: r.GroupName, members: [] }; B.groups.push(g); }
    g.members.push(m.id);
  }
  for (const r of get('JOINT CONSTRAINT ASSIGNMENTS')) {
    if (r.Type && !/diaph/i.test(r.Type)) continue;
    const n = jid.get(r.Joint);
    if (!n) continue;
    let d = B.diaphragms.find((x) => x.id === r.Constraint);
    if (!d) { d = { id: r.Constraint, nodes: [] }; B.diaphragms.push(d); }
    d.nodes.push(n);
  }
  if (get('CONNECTIVITY - AREA').length) B.warnings.push(`ข้าม area/shell ${get('CONNECTIVITY - AREA').length} ชิ้น (ยังไม่มี shell element)`);
  void patType;
  const model = B.build(fileName.replace(/\.[^.]+$/, ''), 'SAP2000');
  return { model, warnings: B.warnings, summary: `${model.nodes.length} joint · ${model.members.length} frame · ${model.cases.length} load pattern · ${model.combos.length} combo` };
}

const q = (s: string) => (/[\s,"]/.test(s) || s === '' ? `"${s.replace(/"/g, "'")}"` : s);
const row = (kv: Record<string, string | number>) => '   ' + Object.entries(kv).map(([k, v]) => `${k}=${typeof v === 'number' ? fmtN(v) : q(v)}`).join('   ');

const DESIGN_TYPE: Record<LoadCase['kind'], string> = { dead: 'Dead', superdead: 'Super Dead', live: 'Live', wind: 'Wind', seismic: 'Quake', other: 'Other' };

/** SAP2000 (or CSiBridge) text file in kN, m. Joint and frame labels are numbered 1, 2, 3 … */
export function writeS2K(model: Model, program: 'SAP2000' | 'CSiBridge' = 'SAP2000'): string {
  const { node, member } = numbering(model);
  const out: string[] = [];
  const table = (name: string, rows: string[]) => { if (rows.length) out.push(`TABLE:  "${name}"`, ...rows, ''); };
  const mat = model.materials[0];
  out.push(`File exported by UCC STRUCT for ${program} - ${new Date().toISOString().slice(0, 10)}`, '');
  table('PROGRAM CONTROL', [row({ ProgramName: program, Version: '24.0.0', CurrUnits: 'KN, m, C', ConcCode: 'ACI 318-19', RegionName: 'Thailand' })]);
  table('ACTIVE DEGREES OF FREEDOM', [row({ UX: 'Yes', UY: 'Yes', UZ: 'Yes', RX: 'Yes', RY: 'Yes', RZ: 'Yes' })]);
  table('MATERIAL PROPERTIES 01 - GENERAL', model.materials.map((m) => row({ Material: matName(m), Type: 'Concrete', SymType: 'Isotropic', TempDepend: 'No', Notes: `fc ${m.fc ?? 24} MPa` })));
  table('MATERIAL PROPERTIES 02 - BASIC MECHANICAL PROPERTIES', model.materials.map((m) => row({ Material: matName(m), UnitWeight: m.gamma, UnitMass: m.gamma / 9.80665, E1: m.E, G12: m.G, U12: Math.max(0, m.E / (2 * m.G) - 1), A1: 9.9e-6 })));
  table('MATERIAL PROPERTIES 03B - CONCRETE DATA', model.materials.map((m) => row({ Material: matName(m), Fc: (m.fc ?? 24) * 1000, LtWtConc: 'No', SSCurveOpt: 'Mander', SSHysType: 'Takeda', SFc: 0.002, SCap: 0.005 })));
  table('FRAME SECTION PROPERTIES 01 - GENERAL', model.sections.map((s) => {
    const r = s.shape?.kind === 'rect' ? s.shape : null;
    const used = model.members.find((m) => m.section === s.id);
    return row({
      SectionName: s.id, Material: matName(mat), Shape: r ? 'Rectangular' : 'General', t3: r ? r.h : Math.sqrt(s.A), t2: r ? r.b : Math.sqrt(s.A),
      Area: s.A, TorsConst: s.J, I33: s.I33, I22: s.I22, AS2: (5 / 6) * s.A, AS3: (5 / 6) * s.A,
      ConcCol: used?.kind === 'column' ? 'Yes' : 'No', ConcBeam: used?.kind === 'column' ? 'No' : 'Yes',
      AMod: 1, A2Mod: 1, A3Mod: 1, JMod: 1, I2Mod: 1, I3Mod: 1, MMod: 1, WMod: 1, Notes: ascii(s.name, s.id),
    });
  }));
  table('JOINT COORDINATES', model.nodes.map((n) => row({ Joint: node.get(n.id)!, CoordSys: 'GLOBAL', CoordType: 'Cartesian', XorR: n.x, Y: n.y, Z: n.z, SpecialJt: 'No', GlobalX: n.x, GlobalY: n.y, GlobalZ: n.z })));
  table('JOINT RESTRAINT ASSIGNMENTS', model.supports.map((s) => row({ Joint: node.get(s.node)!, U1: s.fix[0] ? 'Yes' : 'No', U2: s.fix[1] ? 'Yes' : 'No', U3: s.fix[2] ? 'Yes' : 'No', R1: s.fix[3] ? 'Yes' : 'No', R2: s.fix[4] ? 'Yes' : 'No', R3: s.fix[5] ? 'Yes' : 'No' })));
  table('CONNECTIVITY - FRAME', model.members.map((m) => row({ Frame: member.get(m.id)!, JointI: node.get(m.i)!, JointJ: node.get(m.j)!, IsCurved: 'No' })));
  table('FRAME SECTION ASSIGNMENTS', model.members.map((m) => row({ Frame: member.get(m.id)!, SectionType: rectOf(model, m.section) ? 'Rectangular' : 'General', AutoSelect: 'N.A.', AnalSect: m.section, DesignSect: m.section, MatProp: 'Default' })));
  table('FRAME LOCAL AXES ASSIGNMENTS 1 - TYPICAL', model.members.filter((m) => m.angle).map((m) => row({ Frame: member.get(m.id)!, Angle: m.angle! })));
  const yn = (v?: boolean) => (v ? 'Yes' : 'No');
  table('FRAME RELEASE ASSIGNMENTS 1 - GENERAL', model.members.filter((m) => m.releases && [m.releases.i, m.releases.j].some((r) => r && (r.T || r.M2 || r.M3))).map((m) => row({
    Frame: member.get(m.id)!, PI: 'No', V2I: 'No', V3I: 'No', TI: yn(m.releases!.i?.T), M2I: yn(m.releases!.i?.M2), M3I: yn(m.releases!.i?.M3),
    PJ: 'No', V2J: 'No', V3J: 'No', TJ: yn(m.releases!.j?.T), M2J: yn(m.releases!.j?.M2), M3J: yn(m.releases!.j?.M3), PartialFix: 'No',
  })));
  table('FRAME INSERTION POINT ASSIGNMENTS', model.members.filter((m) => m.offset).map((m) => {
    const oi = m.offset!.i ?? [0, 0, 0], oj = m.offset!.j ?? [0, 0, 0];
    return row({ Frame: member.get(m.id)!, CardinalPt: '10 (Centroid)', Mirror2: 'No', Mirror3: 'No', StiffTransform: 'Yes', Offset1I: oi[0], Offset2I: oi[1], Offset3I: oi[2], Offset1J: oj[0], Offset2J: oj[1], Offset3J: oj[2], CoordSys: 'GLOBAL' });
  }));
  table('LOAD PATTERN DEFINITIONS', model.cases.map((c) => row({ LoadPat: c.id, DesignType: DESIGN_TYPE[c.kind], SelfWtMult: c.selfWeight ?? 0 })));
  table('LOAD CASE DEFINITIONS', model.cases.map((c) => row({ Case: c.id, Type: 'LinStatic', InitialCond: 'Zero', DesignType: DESIGN_TYPE[c.kind], RunCase: 'Yes' })));
  table('CASE - STATIC 1 - LOAD ASSIGNMENTS', model.cases.map((c) => row({ Case: c.id, LoadType: 'Load pattern', LoadName: c.id, LoadSF: 1 })));
  table('JOINT LOADS - FORCE', model.nodalLoads.map((l) => row({ Joint: node.get(l.node)!, LoadPat: l.case, CoordSys: 'GLOBAL', F1: l.F[0], F2: l.F[1], F3: l.F[2], M1: l.F[3], M2: l.F[4], M3: l.F[5] })));
  table('FRAME LOADS - DISTRIBUTED', model.memberLoads.map((l) => {
    const base = { Frame: member.get(l.member)!, LoadPat: l.case };
    const ends = { DistType: 'RelDist', RelDistA: l.a ?? 0, RelDistB: l.b ?? 1 };
    const w1 = l.w, w2 = l.w2 ?? l.w;
    if (l.dir === 'GZ') return row({ ...base, CoordSys: 'GLOBAL', Type: 'Force', Dir: 'Gravity', ...ends, FOverLA: -w1, FOverLB: -w2 });
    if (l.dir === 'GX' || l.dir === 'GY') return row({ ...base, CoordSys: 'GLOBAL', Type: 'Force', Dir: l.dir[1], ...ends, FOverLA: w1, FOverLB: w2 });
    if (l.dir === 'T') return row({ ...base, CoordSys: 'Local', Type: 'Moment', Dir: 1, ...ends, MOverLA: w1, MOverLB: w2 });
    return row({ ...base, CoordSys: 'Local', Type: 'Force', Dir: l.dir[1], ...ends, FOverLA: w1, FOverLB: w2 });
  }));
  table('COMBINATION DEFINITIONS', model.combos.flatMap((c) => Object.entries(c.factors).map(([k, v], i) => (i === 0
    ? row({ ComboName: c.id, ComboType: 'Linear Add', AutoDesign: 'No', CaseName: k, ScaleFactor: v, SteelDesign: 'None', ConcDesign: c.kind === 'service' ? 'None' : 'Strength', AlumDesign: 'None', ColdDesign: 'None' })
    : row({ ComboName: c.id, CaseName: k, ScaleFactor: v })))));
  const dia = model.diaphragms ?? [];
  table('CONSTRAINT DEFINITIONS - DIAPHRAGM', dia.map((d) => row({ Name: d.id, CoordSys: 'GLOBAL', Axis: 'Z', MultiLevel: 'No' })));
  table('JOINT CONSTRAINT ASSIGNMENTS', dia.flatMap((d) => d.nodes.filter((n) => node.has(n)).map((n) => row({ Joint: node.get(n)!, Constraint: d.id, Type: 'Diaphragm' }))));
  const groups = [...(model.groups ?? []), ...(model.designGroups ?? []).map((g) => ({ ...g, name: `DESIGN-${g.name}` }))].map((g, k) => ({ ...g, name: ascii(g.name, `GROUP${k + 1}`) }));
  table('GROUPS 1 - DEFINITIONS', groups.map((g) => row({ GroupName: g.name, Selection: 'Yes', SectionCut: 'Yes', Steel: 'Yes', Concrete: 'Yes' })));
  table('GROUPS 2 - ASSIGNMENTS', groups.flatMap((g) => g.members.filter((id) => member.has(id)).map((id) => row({ GroupName: g.name, ObjectType: 'Frame', ObjectLabel: member.get(id)! }))));
  out.push('END TABLE DATA', '');
  return out.join('\r\n');
}
