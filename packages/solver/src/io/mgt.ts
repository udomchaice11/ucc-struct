// midas Gen (.mgt) and midas Civil (.mct) text command files
import type { LoadCase, Model } from '../types';
import { ascii, caseKind, isService, fmtN, matName, ModelBuilder, num, numbering, unitFactors, type ImportResult } from './common';

/** "1 2 5to9 12to20by2" → numbers */
export function idList(s: string): number[] {
  const out: number[] = [];
  for (const part of s.trim().split(/\s+/)) {
    if (!part) continue;
    const m = part.match(/^(\d+)to(\d+)(?:by(\d+))?$/i);
    if (m) { const by = Number(m[3] ?? 1); for (let k = Number(m[1]); k <= Number(m[2]); k += by) out.push(k); }
    else if (/^\d+$/.test(part)) out.push(Number(part));
  }
  return out;
}

/** Commands with their data lines (comments and blank lines removed). */
function commands(text: string): { cmd: string; head: string; lines: string[] }[] {
  const out: { cmd: string; head: string; lines: string[] }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/;.*$/, '').trim();
    if (!line) continue;
    if (line.startsWith('*')) {
      const [cmd, ...rest] = line.split(/[\s,]+/);
      out.push({ cmd: cmd.toUpperCase(), head: rest.join(' '), lines: [] });
    } else if (out.length) out[out.length - 1].lines.push(line);
  }
  return out;
}

const cells = (line: string) => line.split(',').map((x) => x.trim());

export function readMGT(text: string, fileName = 'midas'): ImportResult {
  const B = new ModelBuilder();
  let f = 1, l = 1;
  const nodes = new Map<number, string>();
  const secs = new Map<number, string>();
  const elems = new Map<number, string>();
  const pending: { id: number; n1: number; n2: number; sec: number; angle: number }[] = [];
  let currentCase = '';
  const cmds = commands(text);
  for (const c of cmds) {
    if (c.cmd === '*UNIT' && c.lines[0]) { const [fu, lu] = cells(c.lines[0]); ({ f, l } = unitFactors(fu, lu)); }
  }
  for (const c of cmds) {
    switch (c.cmd) {
      case '*NODE':
        for (const ln of c.lines) { const [i, x, y, z] = cells(ln); nodes.set(Number(i), B.node(num(x) * l, num(y) * l, num(z) * l, `N${i}`)); }
        break;
      case '*MATERIAL':
        for (const ln of c.lines.slice(0, 1)) {
          const t = cells(ln);
          B.material.name = t[2] || B.material.name;
          const m = (t[2] ?? '').match(/C\s?(\d{2})/i);
          if (m) B.material.fc = Number(m[1]);
          const k = t.findIndex((v, i) => i >= 3 && v === '2');
          if (k > 0 && num(t[k + 1]) > 0) { B.material.E = (num(t[k + 1]) * f) / (l * l); B.material.G = B.material.E / (2 * (1 + num(t[k + 2], 0.2))); }
          else B.material.E = 4700 * Math.sqrt(B.material.fc) * 1000;
        }
        if (c.lines.length > 1) B.warnings.push(`ไฟล์มีวัสดุ ${c.lines.length} ชนิด ใช้ชนิดแรกกับทุกชิ้นส่วน`);
        break;
      case '*SECTION':
        for (const ln of c.lines) {
          const t = cells(ln);
          const id = Number(t[0]);
          if (!Number.isFinite(id) || t[1] === undefined || !/^[A-Z]+$/i.test(t[1])) continue;
          const name = t[2] || `SEC${id}`;
          const sb = t.findIndex((v) => v.toUpperCase() === 'SB');
          if (sb > 0 && t[sb + 1] === '2') secs.set(id, B.rect(num(t[sb + 3]) * l, num(t[sb + 2]) * l, name));
          else { secs.set(id, B.rect(0.3, 0.6, name)); B.warnings.push(`หน้าตัด ${name} ไม่ใช่สี่เหลี่ยมตัน (SB) ใช้ 30×60 ชั่วคราว`); }
        }
        break;
      case '*ELEMENT':
        for (const ln of c.lines) {
          const t = cells(ln);
          if (!/^BEAM$/i.test(t[1])) { if (t[1]) B.warnings.push(`ข้าม element ${t[0]} ชนิด ${t[1]}`); continue; }
          pending.push({ id: Number(t[0]), sec: Number(t[3]), n1: Number(t[4]), n2: Number(t[5]), angle: num(t[6]) });
        }
        break;
    }
  }
  for (const p of pending) {
    const i = nodes.get(p.n1), j = nodes.get(p.n2);
    if (!i || !j) { B.warnings.push(`element ${p.id}: ไม่พบ node`); continue; }
    elems.set(p.id, B.member({ id: `E${p.id}`, i, j, section: secs.get(p.sec) ?? B.sections[0]?.id ?? B.rect(0.3, 0.6), angle: p.angle || undefined }));
  }
  const mem = (id: number) => B.members.find((m) => m.id === elems.get(id));
  for (const c of cmds) {
    switch (c.cmd) {
      case '*CONSTRAINT':
        for (const ln of c.lines) {
          const [list, flag = ''] = cells(ln);
          const fix = flag.padEnd(6, '0').split('').slice(0, 6).map((v) => v === '1') as [boolean, boolean, boolean, boolean, boolean, boolean];
          for (const n of idList(list)) { const id = nodes.get(n); if (id) B.support(id, fix); }
        }
        break;
      case '*FRAME-RLS':
        for (let k = 0; k + 1 < c.lines.length; k += 2) {
          const a = cells(c.lines[k]), b = cells(c.lines[k + 1]);
          const off = /^(YES|NO)$/i.test(a[1]) ? 1 : 0; // newer files add bVALUE
          const fi = (a[1 + off] ?? '').padEnd(6, '0'), fj = (b[0] ?? '').padEnd(6, '0');
          for (const e of idList(a[0])) {
            const m = mem(e);
            if (m) m.releases = { i: { T: fi[3] === '1', M3: fi[4] === '1', M2: fi[5] === '1' }, j: { T: fj[3] === '1', M3: fj[4] === '1', M2: fj[5] === '1' } };
          }
        }
        break;
      case '*OFFSET':
        for (let k = 0; k < c.lines.length; k++) {
          const t = cells(c.lines[k]);
          if (!/^GLOBAL$/i.test(t[1] ?? '')) { B.warnings.push('beam end offset แบบ ELEMENT ยังไม่รองรับ'); continue; }
          const more = t.length < 8 && c.lines[k + 1] ? cells(c.lines[++k]) : [];
          const v = [...t.slice(2), ...more].map((x) => num(x) * l);
          for (const e of idList(t[0])) { const m = mem(e); if (m) m.offset = { i: [v[0], v[1], v[2]], j: [v[3], v[4], v[5]] }; }
        }
        break;
      case '*STLDCASE':
        for (const ln of c.lines) {
          const [name, type, desc] = cells(ln);
          const kind: LoadCase['kind'] = type === 'D' || type === 'DC' ? 'dead' : type === 'L' || type === 'LR' ? 'live' : type === 'W' ? 'wind' : type === 'E' ? 'seismic' : caseKind(name);
          B.addCase({ id: name, name: desc || name, kind });
        }
        break;
      case '*USE-STLD':
        currentCase = c.head.trim();
        if (currentCase && !B.cases.some((x) => x.id === currentCase)) B.addCase({ id: currentCase, name: currentCase, kind: caseKind(currentCase) });
        break;
      case '*SELFWEIGHT': {
        const t = cells(c.lines[0] ?? '0,0,-1');
        const cs = B.cases.find((x) => x.id === currentCase);
        if (cs) cs.selfWeight = -num(t[2], -1);
        break;
      }
      case '*CONLOAD':
        for (const ln of c.lines) {
          const t = cells(ln);
          for (const n of idList(t[0])) {
            const id = nodes.get(n);
            if (id) B.nodalLoads.push({ case: currentCase, node: id, F: [num(t[1]) * f, num(t[2]) * f, num(t[3]) * f, num(t[4]) * f * l, num(t[5]) * f * l, num(t[6]) * f * l] });
          }
        }
        break;
      case '*BEAMLOAD':
        for (const ln of c.lines) {
          const t = cells(ln);
          const [list, cmd, type, dir] = t;
          if (!/^BEAM$/i.test(cmd ?? '')) { B.warnings.push(`ข้าม beam load แบบ ${cmd}`); continue; }
          const moment = /MOMENT/i.test(type);
          if (!/UNILOAD|UNIMOMENT/i.test(type)) { B.warnings.push(`ข้าม beam load แบบ ${type}`); continue; }
          // after bPROJ come optional eccentricity fields (newer versions) then D1,P1,D2,P2…; take the last 8 numbers before GROUP
          const nums = t.slice(5).filter((x) => x !== '' && !/^(YES|NO)$/i.test(x) && !/^[A-Za-z]/.test(x));
          const v = nums.slice(-8).map((x) => num(x));
          const d: 'GX' | 'GY' | 'GZ' | 'L1' | 'L2' | 'L3' | 'T' | null = moment ? (dir === 'LX' ? 'T' : null) : (({ GX: 'GX', GY: 'GY', GZ: 'GZ', LX: 'L1', LY: 'L3', LZ: 'L2' } as Record<string, 'GX' | 'GY' | 'GZ' | 'L1' | 'L2' | 'L3'>)[dir] ?? null);
          if (!d) { B.warnings.push(`ข้าม beam load ทิศ ${dir}`); continue; }
          // midas local y = z × x is opposite to our local 3 = 1 × 2
          const sg = d === 'L3' ? -1 : 1;
          for (const e of idList(list)) {
            const m = mem(e);
            if (m) B.memberLoads.push({ case: currentCase, member: m.id, dir: d, a: v[0], w: (sg * v[1] * f) / (moment ? 1 : l), b: v[2] || 1, w2: (sg * v[3] * f) / (moment ? 1 : l) });
          }
        }
        break;
      case '*LOADCOMB':
        for (let k = 0; k < c.lines.length; k++) {
          const m = c.lines[k].match(/NAME\s*=\s*([^,]+)/i);
          if (!m) continue;
          const name = m[1].trim();
          const factors: Record<string, number> = {};
          while (k + 1 < c.lines.length && !/NAME\s*=/i.test(c.lines[k + 1])) {
            const t = cells(c.lines[++k]);
            for (let q = 0; q + 2 < t.length + 1; q += 3) if (/^ST$/i.test(t[q]) && t[q + 1]) factors[t[q + 1]] = (factors[t[q + 1]] ?? 0) + num(t[q + 2], 1);
              else if (t[q] && !/^ST$/i.test(t[q]) && t[q + 1]) B.warnings.push(`combo ${name}: ส่วน ${t[q]} ${t[q + 1]} ยังไม่รองรับ`);
          }
          B.combos.push({ id: name, name, factors, kind: isService(name) ? 'service' : 'strength' });
        }
        break;
      case '*RIGIDLINK':
        for (const ln of c.lines) {
          const t = cells(ln);
          if ((t[1] ?? '').padEnd(6, '0') !== '110001') { B.warnings.push(`rigid link แบบ ${t[1]} ยังไม่รองรับ`); continue; }
          const ids = [Number(t[0]), ...idList(t[2] ?? '')].map((n) => nodes.get(n)).filter((x): x is string => !!x);
          if (ids.length > 1) B.diaphragms.push({ id: `D${B.diaphragms.length + 1}`, nodes: ids });
        }
        break;
      case '*GROUP':
        for (const ln of c.lines) {
          const t = cells(ln);
          const ids = idList(t[2] ?? '').map((e) => elems.get(e)).filter((x): x is string => !!x);
          if (ids.length) B.groups.push({ name: t[0], members: ids });
        }
        break;
    }
  }
  const model = B.build(fileName.replace(/\.[^.]+$/, ''), 'midas');
  return { model, warnings: B.warnings, summary: `${model.nodes.length} node · ${model.members.length} element · ${model.cases.length} load case · ${model.combos.length} combo` };
}

const LCTYPE: Record<LoadCase['kind'], string> = { dead: 'D', superdead: 'D', live: 'L', wind: 'W', seismic: 'E', other: 'USER' };

/** midas Gen (.mgt) or Civil (.mct) text in kN, m. */
export function writeMGT(model: Model, program: 'Gen' | 'Civil' = 'Gen'): string {
  const { node, member } = numbering(model);
  const mat = model.materials[0];
  const secNo = new Map(model.sections.map((s, i) => [s.id, i + 1]));
  const o: string[] = [];
  o.push(`; midas ${program} text file exported by UCC STRUCT ${new Date().toISOString().slice(0, 10)} - ${ascii(model.name, 'model')}`, '*VERSION', '   8.9.1', '');
  o.push('*UNIT    ; Unit System', '; FORCE, LENGTH, HEAT, TEMPER', '   KN, M, KJ, C', '');
  o.push('*NODE    ; Nodes', '; iNO, X, Y, Z');
  for (const n of model.nodes) o.push(`   ${node.get(n.id)}, ${fmtN(n.x)}, ${fmtN(n.y)}, ${fmtN(n.z)}`);
  o.push('', '*ELEMENT    ; Elements', '; iEL, TYPE, iMAT, iPRO, iN1, iN2, ANGLE, iSUB');
  for (const m of model.members) o.push(`   ${member.get(m.id)}, BEAM, 1, ${secNo.get(m.section)}, ${node.get(m.i)}, ${node.get(m.j)}, ${fmtN(m.angle ?? 0)}, 0`);
  o.push('', '*MATERIAL    ; Material', '; iMAT, TYPE, MNAME, SPHEAT, HEATCO, [DATA1]   ; [DATA1] : 2, ELAST, POISN, THERMAL, DEN, MASS');
  o.push(`   1, USER, ${matName(mat)}, 0, 0, 2, ${fmtN(mat.E)}, ${fmtN(Math.max(0, mat.E / (2 * mat.G) - 1))}, 1e-05, ${fmtN(mat.gamma)}, ${fmtN(mat.gamma / 9.80665)}`);
  o.push('', '*SECTION    ; Section', '; iSEC, TYPE, SNAME, OFFSET, SHAPE, [DATA]   ; [DATA] : 2, D1(H), D2(B), ...');
  for (const s of model.sections) {
    const r = s.shape?.kind === 'rect' ? s.shape : { b: Math.sqrt(s.A), h: Math.sqrt(s.A) };
    o.push(`   ${secNo.get(s.id)}, DBUSER, ${s.id}, CC, SB, 2, ${fmtN(r.h)}, ${fmtN(r.b)}, 0, 0, 0, 0, 0, 0, 0, 0`);
  }
  o.push('', '*CONSTRAINT    ; Supports', '; NODE_LIST, CONST(Dx,Dy,Dz,Rx,Ry,Rz), GROUP');
  for (const s of model.supports) o.push(`   ${node.get(s.node)}, ${s.fix.map((v) => (v ? 1 : 0)).join('')}, `);
  const rel = model.members.filter((m) => m.releases && [m.releases.i, m.releases.j].some((r) => r && (r.T || r.M2 || r.M3)));
  if (rel.length) {
    o.push('', '*FRAME-RLS    ; Beam End Release', '; ELEM_LIST, FLAG-i, Fxi, Fyi, Fzi, Mxi, Myi, Mzi', ';            FLAG-j, Fxj, Fyj, Fzj, Mxj, Myj, Mzj, GROUP');
    // midas local y/z: strong-axis bending (our M3) is about local y, weak (our M2) about local z
    const flag = (r?: { T?: boolean; M2?: boolean; M3?: boolean }) => `000${r?.T ? 1 : 0}${r?.M3 ? 1 : 0}${r?.M2 ? 1 : 0}`;
    for (const m of rel) o.push(`   ${member.get(m.id)}, ${flag(m.releases!.i)}, 0, 0, 0, 0, 0, 0`, `        ${flag(m.releases!.j)}, 0, 0, 0, 0, 0, 0, `);
  }
  const off = model.members.filter((m) => m.offset);
  if (off.length) {
    o.push('', '*OFFSET    ; Beam End Offset', '; ELEM_LIST, TYPE, RGDXi, RGDYi, RGDZi, RGDXj, RGDYj, RGDZj, GROUP');
    for (const m of off) { const a = m.offset!.i ?? [0, 0, 0], b = m.offset!.j ?? [0, 0, 0]; o.push(`   ${member.get(m.id)}, GLOBAL, ${[...a, ...b].map((v) => fmtN(v)).join(', ')}, `); }
  }
  const dia = (model.diaphragms ?? []).filter((d) => d.nodes.length > 1);
  if (dia.length) {
    o.push('', '*RIGIDLINK    ; Rigid Link (rigid floor diaphragm: Dx, Dy, Rz)', '; M-NODE, DOF, S-NODE LIST, GROUP');
    for (const d of dia) o.push(`   ${node.get(d.nodes[0])}, 110001, ${d.nodes.slice(1).map((n) => node.get(n)).join(' ')}, `);
  }
  o.push('', '*STLDCASE    ; Static Load Cases', '; LCNAME, LCTYPE, DESC');
  for (const c of model.cases) o.push(`   ${c.id}, ${LCTYPE[c.kind]}, ${ascii(c.name.replace(/,/g, ' '), c.id)}`);
  for (const c of model.cases) {
    const nl = model.nodalLoads.filter((x) => x.case === c.id), ml = model.memberLoads.filter((x) => x.case === c.id);
    if (!c.selfWeight && !nl.length && !ml.length) continue;
    o.push('', `*USE-STLD, ${c.id}`);
    if (c.selfWeight) o.push('', '*SELFWEIGHT    ; Self Weight', '; X, Y, Z, GROUP', `   0, 0, ${fmtN(-c.selfWeight)}, `);
    if (nl.length) {
      o.push('', '*CONLOAD    ; Nodal Loads', '; NODE_LIST, FX, FY, FZ, MX, MY, MZ, GROUP');
      for (const x of nl) o.push(`   ${node.get(x.node)}, ${x.F.map((v) => fmtN(v)).join(', ')}, `);
    }
    if (ml.length) {
      o.push('', '*BEAMLOAD    ; Element Beam Loads', '; ELEM_LIST, CMD, TYPE, DIR, bPROJ, D1, P1, D2, P2, D3, P3, D4, P4, GROUP');
      for (const x of ml) {
        const dir = x.dir === 'T' ? 'LX' : x.dir === 'L1' ? 'LX' : x.dir === 'L2' ? 'LZ' : x.dir === 'L3' ? 'LY' : x.dir;
        const type = x.dir === 'T' ? 'UNIMOMENT' : 'UNILOAD';
        const sg = x.dir === 'L3' ? -1 : 1;
        o.push(`   ${member.get(x.member)}, BEAM, ${type}, ${dir}, NO, ${fmtN(x.a ?? 0)}, ${fmtN(sg * x.w)}, ${fmtN(x.b ?? 1)}, ${fmtN(sg * (x.w2 ?? x.w))}, 0, 0, 0, 0, `);
      }
    }
  }
  o.push('', '*LOADCOMB    ; Combinations', '; NAME=NAME, KIND, iTYPE, DESC', ';      ANAL1, LCNAME1, FACT1, ...');
  for (const c of model.combos) {
    o.push(`   NAME=${c.id}, ${c.kind === 'service' ? 'GEN' : 'CONC'}, 0, ${ascii(c.name.replace(/,/g, ' '), c.id)}`);
    o.push('        ' + Object.entries(c.factors).map(([k, v]) => `ST, ${k}, ${fmtN(v)}`).join(', '));
  }
  const groups = [...(model.groups ?? []), ...(model.designGroups ?? []).map((g) => ({ ...g, name: `DESIGN-${g.name}` }))];
  if (groups.length) {
    o.push('', '*GROUP    ; Group', '; NAME, NODE_LIST, ELEM_LIST');
    groups.forEach((g, k) => o.push(`   ${ascii(g.name, `GROUP${k + 1}`).replace(/[,\s]/g, '_')}, , ${g.members.map((id) => member.get(id)).filter(Boolean).join(' ')}`));
  }
  o.push('', '*ENDDATA', '');
  return o.join('\r\n');
}
