import { dpt1311Pressure, ministerialWind, thaiSeismic, type BangkokBasinZone, type SeismicDamping, type SeismicSystem, type SiteClass, type Terrain, type WindZone } from './thai';
import type { SeismicRegulationInput } from './seismicRegulation';
import type { ConcreteDesignCode } from './design';
import type { DptDriftSystem } from './dptDesign';
import type { Combo, Diaphragm, LoadCase, MemberDef, MemberLoad, Model, NodalLoad, NodeDef, Section, SlabPanel, SupportDef } from './types';

export type SlabType = 'two-way' | 'one-way-x' | 'one-way-y' | 'plank' | 'post-tensioned';

export interface BuildingParams {
  name: string;
  modelSource?: 'manual';
  designCode?: ConcreteDesignCode;
  /** Bay widths along X, m */
  xSpans: number[];
  /** Bay widths along Y, m */
  ySpans: number[];
  /** Story heights from the base up, m */
  storyHeights: number[];
  column: { b: number; h: number };
  beam: { b: number; h: number };
  /** Concrete f'c, main bar fy, stirrup fys — MPa */
  fc: number;
  fy: number;
  fys: number;
  slab: { type: SlabType; t: number; plankDl: number; topping: number };
  /** Cantilever slab overhang beyond each outer grid line, m */
  cantilever: { xNeg: number; xPos: number; yNeg: number; yPos: number };
  sdl: number;
  ll: number;
  roofLl: number;
  /** Optional gable frame geometry above the top floor, meters. */
  gableRise?: number;
  wall: { load: number; where: 'perimeter' | 'all' | 'none' };
  /**
   * facade / diaphragm: user pressures px, py. ministerial: minimum pressures of the Ministerial Regulation B.E. 2566 clause 17.
   * dpt1311: static procedure of DPT 1311-50.
   */
  wind: {
    method: 'facade' | 'diaphragm' | 'none' | 'ministerial' | 'dpt1311'; px: number; py: number;
    terrain?: Terrain; publicLarge?: boolean; zone?: WindZone; exposure?: 'A' | 'B'; Iw?: number;
  };
  /** cs: user coefficient Cs and exponent k. thai: DPT 1301/1302-61 equivalent static procedure. */
  seismic: {
    cs: number; k: number; method?: 'cs' | 'thai';
    Ss?: number; S1?: number; site?: SiteClass; Ie?: number; system?: SeismicSystem; sds?: number; sd1?: number;
    basinZone?: BangkokBasinZone; basinDamping?: SeismicDamping;
    driftSystem?: DptDriftSystem;
  };
  seismicRegulation?: SeismicRegulationInput;
  /** aci: ACI 318-19 combinations. thai2566: strength combinations of the Ministerial Regulation B.E. 2566 clause 7. */
  combos?: 'aci' | 'thai2566';
  diaphragm: boolean;
  /** Allowable soil bearing, kN/m² */
  qa: number;
  /** Optional grid line and story names (defaults: A, B, C… / 1, 2, 3… / Base, 2F… Roof) */
  gridOrigin?: { x: number; y: number };
  xLabels?: string[];
  yLabels?: string[];
  storyNames?: string[];
}

export const defaultBuilding: BuildingParams = {
  name: 'อาคารสำนักงาน 4 ชั้น',
  xSpans: [6, 6, 6],
  ySpans: [5, 5],
  storyHeights: [3.5, 3.5, 3.5, 3.5],
  column: { b: 0.4, h: 0.4 },
  beam: { b: 0.3, h: 0.6 },
  fc: 24,
  fy: 390,
  fys: 235,
  slab: { type: 'two-way', t: 0.15, plankDl: 2.0, topping: 0.05 },
  cantilever: { xNeg: 0, xPos: 0, yNeg: 1.5, yPos: 0 },
  sdl: 1.5,
  ll: 2.5,
  roofLl: 1.0,
  wall: { load: 1.8, where: 'perimeter' },
  wind: { method: 'diaphragm', px: 0.8, py: 0.8, terrain: 'urban', publicLarge: false, zone: '1', exposure: 'B', Iw: 1 },
  seismic: { cs: 0.05, k: 1, method: 'cs', Ss: 0.3, S1: 0.1, site: 'D', Ie: 1, system: 'rc-imf' },
  combos: 'aci',
  diaphragm: true,
  qa: 150,
};

export const emptyBuilding: BuildingParams = {
  ...defaultBuilding,
  name: 'อาคารใหม่', modelSource: 'manual', xSpans: [], ySpans: [], storyHeights: [],
  sdl: 0, ll: 0, roofLl: 0, diaphragm: false,
  wall: { load: 0, where: 'none' }, wind: { method: 'none', px: 0, py: 0 }, seismic: { cs: 0, k: 1, method: 'cs' },
};

/** Fills in fields missing from older saved projects. */
export function normalizeParams(p: Partial<BuildingParams> & Record<string, unknown>): BuildingParams {
  const d = defaultBuilding;
  const legacySlab = typeof p.slab === 'number' ? (p.slab as unknown as number) : undefined;
  const legacyLat = typeof (p as { lateral?: number }).lateral === 'number' ? (p as { lateral: number }).lateral : undefined;
  return {
    ...d,
    ...p,
    column: { ...d.column, ...(p.column ?? {}) },
    beam: { ...d.beam, ...(p.beam ?? {}) },
    slab: legacySlab !== undefined ? { ...d.slab, t: legacySlab } : { ...d.slab, ...(p.slab ?? {}) },
    cantilever: { ...d.cantilever, ...(p.cantilever ?? {}) },
    wall: { ...d.wall, ...(p.wall ?? {}) },
    wind: legacyLat !== undefined ? { ...d.wind, px: legacyLat, py: 0 } : { ...d.wind, ...(p.wind ?? {}) },
    seismic: { ...d.seismic, ...(p.seismic ?? {}) },
    fy: p.fy ?? d.fy,
    fys: p.fys ?? d.fys,
    qa: p.qa ?? d.qa,
    diaphragm: p.diaphragm ?? d.diaphragm,
  } as BuildingParams;
}

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function rectSection(id: string, name: string, b: number, h: number): Section {
  // h along local 2 (depth), b along local 3
  const a = Math.max(b, h), c = Math.min(b, h);
  const beta = 1 / 3 - 0.21 * (c / a) * (1 - c ** 4 / (12 * a ** 4));
  return { id, name, A: b * h, I33: (b * h ** 3) / 12, I22: (h * b ** 3) / 12, J: beta * a * c ** 3, shape: { kind: 'rect', b, h } };
}

/** Gross T properties for linear frame analysis. centroid is measured from the web bottom. */
export function teeSection(id: string, name: string, b: number, h: number, bf: number, tf: number): Section {
  if (![b, h, bf, tf].every((v) => Number.isFinite(v) && v > 0) || bf <= b || tf >= h) throw new Error('ตรวจความกว้างปีกและความหนาปีกตัว T');
  const web = rectSection('', '', b, h - tf), flange = rectSection('', '', bf, tf);
  const yw = (h - tf) / 2, yf = h - tf / 2;
  const A = web.A + flange.A;
  const centroid = (web.A * yw + flange.A * yf) / A;
  const I33 = web.I33 + web.A * (yw - centroid) ** 2 + flange.I33 + flange.A * (yf - centroid) ** 2;
  return { id, name, A, I33, I22: web.I22 + flange.I22, J: web.J + flange.J, shape: { kind: 'tee', b, h, bf, tf, centroid } };
}

export const sectionName = (prefix: string, b: number, h: number) => `${prefix}${Math.round(b * 100)}x${Math.round(h * 100)}`;

/** Trapezoid along a member of length L: zero at both ends rising over length r to peak q. */
function trapezoid(caseId: string, member: string, L: number, r: number, q: number): MemberLoad[] {
  if (q === 0) return [];
  const rr = Math.min(r, L / 2) / L;
  const out: MemberLoad[] = [{ case: caseId, member, dir: 'GZ', w: 0, w2: -q, a: 0, b: rr }];
  if (rr < 0.5 - 1e-9) out.push({ case: caseId, member, dir: 'GZ', w: -q, w2: -q, a: rr, b: 1 - rr });
  out.push({ case: caseId, member, dir: 'GZ', w: -q, w2: 0, a: 1 - rr, b: 1 });
  return out;
}

function buildingCombos(preset: BuildingParams['combos'], lat: string[]): Combo[] {
  const D = { DL: 1, SDL: 1 };
  const scale = (o: Record<string, number>, f: number) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v * f]));
  const lateral = (id: string, f: number) => (f > 0 ? `+ ${f.toFixed(1)}${id}` : `− ${Math.abs(f).toFixed(1)}${id}`);
  let combos: Combo[];
  let n = 3;
  if (preset === 'thai2566') {
    combos = [
      { id: 'U1', name: '1.4D + 1.7L', factors: { ...scale(D, 1.4), LL: 1.7 }, kind: 'strength' },
      { id: 'U2', name: '1.4D', factors: scale(D, 1.4), kind: 'strength' },
    ];
    for (const L of lat) {
      const f = L.startsWith('W') ? 1.6 : 1.0;
      for (const s of [1, -1]) {
        combos.push({ id: `U${n++}`, name: `0.75(1.4D + 1.7L) ${lateral(L, s * f)}`, factors: { ...scale(D, 1.05), LL: 1.275, [L]: s * f }, kind: 'strength' });
        combos.push({ id: `U${n++}`, name: `0.9D ${lateral(L, s * f)}`, factors: { ...scale(D, 0.9), [L]: s * f }, kind: 'strength' });
      }
    }
  } else {
    combos = [
      { id: 'U1', name: '1.4D', factors: scale(D, 1.4), kind: 'strength' },
      { id: 'U2', name: '1.2D + 1.6L', factors: { ...scale(D, 1.2), LL: 1.6 }, kind: 'strength' },
    ];
    for (const L of lat) {
      for (const s of [1, -1]) {
        combos.push({ id: `U${n++}`, name: `1.2D + 1.0L ${lateral(L, s)}`, factors: { ...scale(D, 1.2), LL: 1.0, [L]: s }, kind: 'strength' });
        combos.push({ id: `U${n++}`, name: `0.9D ${lateral(L, s)}`, factors: { ...scale(D, 0.9), [L]: s }, kind: 'strength' });
      }
    }
  }
  combos.push({ id: 'S1', name: 'D + L (ใช้งาน)', factors: { ...D, LL: 1 }, kind: 'service' });
  return combos;
}

const gravityCases = (): LoadCase[] => [
  { id: 'DL', name: 'น้ำหนักตัวเองและพื้น (DL)', kind: 'dead', selfWeight: 1 },
  { id: 'SDL', name: 'น้ำหนักบรรทุกคงที่เพิ่ม + ผนัง (SDL)', kind: 'superdead' },
  { id: 'LL', name: 'น้ำหนักจร (LL)', kind: 'live' },
];

export function generateBuilding(raw: BuildingParams): Model {
  const p = normalizeParams(raw as BuildingParams & Record<string, unknown>);
  const xs = [0];
  p.xSpans.forEach((s) => xs.push(xs[xs.length - 1] + s));
  const ys = [0];
  p.ySpans.forEach((s) => ys.push(ys[ys.length - 1] + s));
  const zs = [0];
  p.storyHeights.forEach((h) => zs.push(zs[zs.length - 1] + h));
  const nStory = p.storyHeights.length;
  const pick = (list: string[] | undefined, i: number, fallback: string, used: Set<string>) => {
    const v = (list?.[i] ?? '').trim();
    let out = v && !used.has(v) && !/[\s/~@-]/.test(v) ? v : fallback;
    for (let n = 2; used.has(out); n++) out = `${fallback}_${n}`;
    used.add(out);
    return out;
  };
  const usedS = new Set<string>(), usedX = new Set<string>(), usedY = new Set<string>();
  const sNames = Array.from({ length: nStory + 1 }, (_, k) => pick(p.storyNames, k, k === 0 ? 'Base' : p.modelSource === 'manual' ? `${k}F` : k === nStory ? 'Roof' : `${k + 1}F`, usedS));
  const storyName = (k: number) => sNames[k];
  const gx = xs.map((x, i) => ({ label: pick(p.xLabels, i, LETTERS[i] ?? `X${i + 1}`, usedX), x }));
  const gy = ys.map((y, i) => ({ label: pick(p.yLabels, i, String(i + 1), usedY), y }));
  const Lx = xs[xs.length - 1], Ly = ys[ys.length - 1];

  const nodes: NodeDef[] = [];
  const nid = (i: number, j: number, k: number) => `${gx[i].label}${gy[j].label}-${storyName(k)}`;

  const Ec = 4700 * Math.sqrt(p.fc) * 1000; // kPa
  const materials = [{ id: 'C', name: `คอนกรีต f'c ${p.fc} MPa`, E: Ec, G: Ec / (2 * (1 + 0.2)), gamma: 24, fc: p.fc, fy: p.fy, fys: p.fys }];
  const colSec = rectSection('COL', sectionName('C', p.column.b, p.column.h), p.column.b, p.column.h);
  const beamSec = rectSection('BEAM', sectionName('B', p.beam.b, p.beam.h), p.beam.b, p.beam.h);

  if (p.modelSource === 'manual') {
    const origin = p.gridOrigin ?? { x: 0, y: 0 };
    return {
      version: 1, name: p.name, units: 'kN-m', nodes, members: [], materials, sections: [colSec, beamSec], supports: [],
      cases: gravityCases(), nodalLoads: [], memberLoads: [], combos: buildingCombos(p.combos, []), analysis: { dim: '3D' },
      meta: {
        mode: 'building', qa: p.qa, slabs: [],
        gridX: p.xSpans.length || p.xLabels?.length ? gx.map((grid) => ({ ...grid, x: grid.x + origin.x })) : [],
        gridY: p.ySpans.length || p.yLabels?.length ? gy.map((grid) => ({ ...grid, y: grid.y + origin.y })) : [],
        stories: zs.map((z, k) => ({ name: storyName(k), z })),
      },
    };
  }
  zs.forEach((z, k) => xs.forEach((x, i) => ys.forEach((y, j) => nodes.push({ id: nid(i, j, k), x, y, z }))));

  const bx = (i: number, j: number, k: number) => `B-${gx[i].label}${gx[i + 1].label}/${gy[j].label}-${storyName(k)}`;
  const by = (i: number, j: number, k: number) => `B-${gx[i].label}/${gy[j].label}${gy[j + 1].label}-${storyName(k)}`;
  const members: MemberDef[] = [];
  for (let k = 1; k <= nStory; k++) {
    xs.forEach((_, i) => ys.forEach((_, j) => members.push({ id: `C-${gx[i].label}${gy[j].label}-${storyName(k)}`, i: nid(i, j, k - 1), j: nid(i, j, k), section: 'COL', material: 'C', kind: 'column' })));
    ys.forEach((_, j) => p.xSpans.forEach((_, i) => members.push({ id: bx(i, j, k), i: nid(i, j, k), j: nid(i + 1, j, k), section: 'BEAM', material: 'C', kind: 'beam' })));
    xs.forEach((_, i) => p.ySpans.forEach((_, j) => members.push({ id: by(i, j, k), i: nid(i, j, k), j: nid(i, j + 1, k), section: 'BEAM', material: 'C', kind: 'beam' })));
  }
  const supports: SupportDef[] = [];
  xs.forEach((_, i) => ys.forEach((_, j) => supports.push({ node: nid(i, j, 0), fix: [true, true, true, true, true, true] })));

  const Htot = zs[nStory];
  const thaiWind = p.wind.method === 'ministerial' || p.wind.method === 'dpt1311';
  /** Design wind pressure (kPa) at height z in the X and Y directions */
  const dptPressure = (z: number) => dpt1311Pressure(z, Htot, { zone: p.wind.zone ?? '1', exposure: p.wind.exposure ?? 'B', Iw: p.wind.Iw ?? 1 });
  const windAt = (z: number, dir: 'x' | 'y') => {
    if (p.wind.method === 'ministerial') return ministerialWind(z, p.wind.terrain ?? 'urban', !!p.wind.publicLarge);
    if (p.wind.method === 'dpt1311') return dptPressure(z).total;
    return dir === 'x' ? p.wind.px : p.wind.py;
  };
  const hasWind = p.wind.method !== 'none' && (thaiWind || p.wind.px > 0 || p.wind.py > 0);
  const seismic = p.seismic;
  const seis = seismic.method === 'thai'
    ? thaiSeismic({ ...seismic, Ss: seismic.Ss ?? 0.3, S1: seismic.S1 ?? 0.1, site: seismic.site ?? 'D', Ie: seismic.Ie ?? 1, system: seismic.system ?? 'rc-imf' }, Htot)
    : null;
  const Cs = seis?.Cs ?? seismic.cs;
  const kExp = seis ? seis.k : p.seismic.k;
  const hasSeis = Cs > 0;
  const cases = gravityCases();
  if (hasWind) cases.push({ id: 'WX', name: 'แรงลมทิศ X (WX)', kind: 'wind' }, { id: 'WY', name: 'แรงลมทิศ Y (WY)', kind: 'wind' });
  if (hasSeis) cases.push({ id: 'EX', name: 'แรงแผ่นดินไหวทิศ X (EX)', kind: 'seismic' }, { id: 'EY', name: 'แรงแผ่นดินไหวทิศ Y (EY)', kind: 'seismic' });

  const memberLoads: MemberLoad[] = [];
  const slabs: SlabPanel[] = [];
  const slabDead = p.slab.type === 'plank' ? p.slab.plankDl + 24 * p.slab.topping : 24 * p.slab.t;
  const slabT = p.slab.type === 'plank' ? p.slab.topping + 0.1 : p.slab.t;
  const nx = p.xSpans.length, ny = p.ySpans.length;
  for (let k = 1; k <= nStory; k++) {
    const ql = k === nStory ? p.roofLl : p.ll;
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny; j++) {
        const lx = p.xSpans[i], ly = p.ySpans[j];
        let type: SlabPanel['type'] = p.slab.type;
        if (type === 'plank') type = lx <= ly ? 'one-way-x' : 'one-way-y';
        const edges = { bot: bx(i, j, k), top: bx(i, j + 1, k), left: by(i, j, k), right: by(i + 1, j, k) };
        const slabId = `S-${gx[i].label}${gy[j].label}-${storyName(k)}`;
        const before = memberLoads.length;
        for (const [cid, q] of [['DL', slabDead], ['SDL', p.sdl], ['LL', ql]] as [string, number][]) {
          if (!q) continue;
          if (type === 'two-way' || type === 'post-tensioned') {
            const r = Math.min(lx, ly) / 2;
            memberLoads.push(...trapezoid(cid, edges.bot, lx, r, q * r), ...trapezoid(cid, edges.top, lx, r, q * r));
            memberLoads.push(...trapezoid(cid, edges.left, ly, r, q * r), ...trapezoid(cid, edges.right, ly, r, q * r));
          } else if (type === 'one-way-x') {
            for (const m of [edges.left, edges.right]) memberLoads.push({ case: cid, member: m, dir: 'GZ', w: (-q * lx) / 2 });
          } else {
            for (const m of [edges.bot, edges.top]) memberLoads.push({ case: cid, member: m, dir: 'GZ', w: (-q * ly) / 2 });
          }
        }
        for (let q = before; q < memberLoads.length; q++) memberLoads[q].src = slabId;
        slabs.push({
          id: slabId, story: storyName(k), x0: xs[i], y0: ys[j], x1: xs[i + 1], y1: ys[j + 1], z: zs[k],
          type: p.slab.type === 'plank' ? 'plank' : type, thickness: slabT,
          topping: p.slab.type === 'plank' ? p.slab.topping : undefined, dead: slabDead + p.sdl, sdl: p.sdl, live: ql,
          continuous: [i > 0 || p.cantilever.xNeg > 0, i < nx - 1 || p.cantilever.xPos > 0, j > 0 || p.cantilever.yNeg > 0, j < ny - 1 || p.cantilever.yPos > 0],
        });
      }
    }
    // Cantilever slabs: shear and torque on the edge beams
    const cant: { c: number; n: [number, number]; beams: { id: string; e1: [number, number] }[]; x0: number; x1: number; y0: number; y1: number }[] = [
      { c: p.cantilever.yNeg, n: [0, -1], beams: p.xSpans.map((_, i) => ({ id: bx(i, 0, k), e1: [1, 0] as [number, number] })), x0: 0, x1: Lx, y0: -p.cantilever.yNeg, y1: 0 },
      { c: p.cantilever.yPos, n: [0, 1], beams: p.xSpans.map((_, i) => ({ id: bx(i, ny, k), e1: [1, 0] as [number, number] })), x0: 0, x1: Lx, y0: Ly, y1: Ly + p.cantilever.yPos },
      { c: p.cantilever.xNeg, n: [-1, 0], beams: p.ySpans.map((_, j) => ({ id: by(0, j, k), e1: [0, 1] as [number, number] })), x0: -p.cantilever.xNeg, x1: 0, y0: 0, y1: Ly },
      { c: p.cantilever.xPos, n: [1, 0], beams: p.ySpans.map((_, j) => ({ id: by(nx, j, k), e1: [0, 1] as [number, number] })), x0: Lx, x1: Lx + p.cantilever.xPos, y0: 0, y1: Ly },
    ];
    for (const ct of cant) {
      if (!(ct.c > 0)) continue;
      const first = memberLoads.length;
      for (const [cid, q] of [['DL', slabDead], ['SDL', p.sdl], ['LL', ql]] as [string, number][]) {
        if (!q) continue;
        const f = q * ct.c; // kN/m downward
        // m = r × F with r = n·c/2 (horizontal), F = (0, 0, −f): m = (r_y·(−f), −r_x·(−f), 0)
        const rx = (ct.n[0] * ct.c) / 2, ry = (ct.n[1] * ct.c) / 2;
        const mx = -ry * f, my = rx * f;
        for (const bm of ct.beams) {
          memberLoads.push({ case: cid, member: bm.id, dir: 'GZ', w: -f });
          memberLoads.push({ case: cid, member: bm.id, dir: 'T', w: mx * bm.e1[0] + my * bm.e1[1] });
        }
      }
      for (let q = first; q < memberLoads.length; q++) memberLoads[q].src = `S-CANT${ct.n.join('')}-${storyName(k)}`;
      slabs.push({ id: `S-CANT${ct.n.join('')}-${storyName(k)}`, story: storyName(k), x0: ct.x0, y0: ct.y0, x1: ct.x1, y1: ct.y1, z: zs[k], type: 'cantilever', postTensioned: p.slab.type === 'post-tensioned' || undefined, thickness: slabT, dead: slabDead + p.sdl, sdl: p.sdl, live: ql, continuous: [false, false, false, false] });
    }
    // Masonry walls of the story above sit on this level's beams
    if (k < nStory && p.wall.where !== 'none' && p.wall.load > 0) {
      const hw = Math.max(0, p.storyHeights[k] - p.beam.h);
      const w = p.wall.load * hw;
      for (let j = 0; j <= ny; j++) for (let i = 0; i < nx; i++) {
        if (p.wall.where === 'all' || j === 0 || j === ny) memberLoads.push({ case: 'SDL', member: bx(i, j, k), dir: 'GZ', w: -w });
      }
      for (let i = 0; i <= nx; i++) for (let j = 0; j < ny; j++) {
        if (p.wall.where === 'all' || i === 0 || i === nx) memberLoads.push({ case: 'SDL', member: by(i, j, k), dir: 'GZ', w: -w });
      }
    }
  }

  // Lateral loads
  const nodalLoads: NodalLoad[] = [];
  const levelNodes = (k: number) => xs.flatMap((_, i) => ys.map((_, j) => nid(i, j, k)));
  const tribY = (j: number) => ((p.ySpans[j - 1] ?? 0) + (p.ySpans[j] ?? 0)) / 2;
  const tribX = (i: number) => ((p.xSpans[i - 1] ?? 0) + (p.xSpans[i] ?? 0)) / 2;
  const hTrib = (k: number) => p.storyHeights[k - 1] / 2 + (p.storyHeights[k] ?? 0) / 2;
  if (hasWind) {
    for (let k = 1; k <= nStory; k++) {
      const Fx = windAt(zs[k], 'x') * Ly * hTrib(k), Fy = windAt(zs[k], 'y') * Lx * hTrib(k);
      if (p.wind.method === 'facade') {
        ys.forEach((_, j) => nodalLoads.push({ case: 'WX', node: nid(0, j, k), F: [(Fx * tribY(j)) / Ly, 0, 0, 0, 0, 0] }));
        xs.forEach((_, i) => nodalLoads.push({ case: 'WY', node: nid(i, 0, k), F: [0, (Fy * tribX(i)) / Lx, 0, 0, 0, 0] }));
      } else {
        const ln = levelNodes(k);
        for (const n of ln) {
          nodalLoads.push({ case: 'WX', node: n, F: [Fx / ln.length, 0, 0, 0, 0, 0] });
          nodalLoads.push({ case: 'WY', node: n, F: [0, Fy / ln.length, 0, 0, 0, 0] });
        }
      }
    }
  }
  // Seismic weight per level and equivalent static forces
  const levelW: number[] = [0];
  {
    const colW = 24 * colSec.A, beamW = 24 * beamSec.A;
    const nCol = xs.length * ys.length;
    const beamLen = ys.length * Lx + xs.length * Ly;
    const cantArea = p.cantilever.xNeg * Ly + p.cantilever.xPos * Ly + p.cantilever.yNeg * Lx + p.cantilever.yPos * Lx;
    for (let k = 1; k <= nStory; k++) {
      const area = Lx * Ly + cantArea;
      let W = area * (slabDead + p.sdl) + beamLen * beamW + nCol * colW * hTrib(k);
      if (p.wall.where !== 'none' && k < nStory) {
        const len = p.wall.where === 'all' ? beamLen : 2 * (Lx + Ly);
        W += len * p.wall.load * Math.max(0, p.storyHeights[k] - p.beam.h);
      }
      levelW.push(W);
    }
  }
  const Wt = levelW.reduce((s, v) => s + v, 0);
  const V = hasSeis ? Cs * Wt : 0;
  const storyF: number[] = [0];
  if (hasSeis) {
    const den = levelW.reduce((s, w, k) => s + w * zs[k] ** kExp, 0);
    for (let k = 1; k <= nStory; k++) {
      const Fk = (V * levelW[k] * zs[k] ** kExp) / den;
      storyF.push(Fk);
      const ln = levelNodes(k);
      for (const n of ln) {
        nodalLoads.push({ case: 'EX', node: n, generatedSeismic: true, F: [Fk / ln.length, 0, 0, 0, 0, 0] });
        nodalLoads.push({ case: 'EY', node: n, generatedSeismic: true, F: [0, Fk / ln.length, 0, 0, 0, 0] });
      }
    }
  }

  const diaphragms: Diaphragm[] = [];
  if (p.diaphragm) for (let k = 1; k <= nStory; k++) diaphragms.push({ id: `D-${storyName(k)}`, nodes: levelNodes(k) });

  const lat = [...(hasWind ? ['WX', 'WY'] : []), ...(hasSeis ? ['EX', 'EY'] : [])];
  const combos = buildingCombos(p.combos, lat);

  const rise = p.gableRise ?? 0;
  if (Number.isFinite(rise) && rise > 0) {
    const ridges = xs.map((x, i) => {
      const id = `RoofRidge/${gx[i].label}`;
      nodes.push({ id, x, y: Ly / 2, z: Htot + rise });
      return id;
    });
    for (let i = 0; i < xs.length; i++) {
      const ridge = ridges[i];
      const addRoofMember = (id: string, start: string, end: string) => {
        members.push({ id, i: start, j: end, section: 'BEAM', material: 'C', kind: 'brace' });
      };
      addRoofMember(`RoofRafter/${gx[i].label}/1`, nid(i, 0, nStory), ridge);
      addRoofMember(`RoofRafter/${gx[i].label}/2`, ridge, nid(i, ny, nStory));
      if (i) addRoofMember(`RoofRidgeBeam/${gx[i].label}`, ridges[i - 1], ridge);
    }
  }

  const origin = p.gridOrigin;
  if (origin) {
    for (const node of nodes) { node.x += origin.x; node.y += origin.y; }
    for (const grid of gx) grid.x += origin.x;
    for (const grid of gy) grid.y += origin.y;
    for (const slab of slabs) {
      slab.x0 += origin.x; slab.x1 += origin.x;
      slab.y0 += origin.y; slab.y1 += origin.y;
    }
  }

  return {
    version: 1,
    name: p.name,
    units: 'kN-m',
    nodes,
    members,
    materials,
    sections: [colSec, beamSec],
    supports,
    cases,
    nodalLoads,
    memberLoads,
    combos,
    diaphragms,
    analysis: { dim: '3D' },
    meta: {
      mode: 'building',
      gridX: gx,
      gridY: gy,
      stories: zs.map((z, k) => ({ name: storyName(k), z })),
      slabs,
      qa: p.qa,
      seismicWeight: levelW,
      baseShear: V,
      lateral: {
        wind: hasWind ? {
          method: p.wind.method,
          levels: zs.slice(1).map((z, k) => {
            const areaX = Ly * hTrib(k + 1), areaY = Lx * hTrib(k + 1);
            const px = windAt(z, 'x'), py = windAt(z, 'y');
            return { story: storyName(k + 1), z, px, py, areaX, areaY, Fx: px * areaX, Fy: py * areaY,
              ...(p.wind.method === 'dpt1311' ? dptPressure(z) : {}) };
          }),
        } : undefined,
        seismic: hasSeis ? {
          method: p.seismic.method ?? 'cs', Cs, k: kExp, W: Wt, V, H: Htot,
          ...(seis ? { standardRevision: 1 as const, SDS: seis.SDS, SD1: seis.SD1, T: seis.T, Sa: seis.Sa, R: seis.R, Ie: seis.Ie, Cd: seis.Cd,
            ...(seismic.basinZone ? { basinZone: seismic.basinZone, basinDamping: seismic.basinDamping ?? 5 }
              : seismic.sds != null || seismic.sd1 != null ? { spectralOverride: true }
              : { Ss: seismic.Ss ?? 0.3, S1: seismic.S1 ?? 0.1, site: seismic.site ?? 'D', Fa: seis.Fa, Fv: seis.Fv }),
          } : {}),
          levels: zs.slice(1).map((z, k) => ({ story: storyName(k + 1), z, W: levelW[k + 1], F: storyF[k + 1] ?? 0 })),
        } : undefined,
        seismicInputError: seis?.tableOutOfRange ? `คาบ T = ${seis.T.toFixed(2)} วินาที อยู่นอกช่วง 0.01–6 วินาทีของตารางแอ่งกรุงเทพฯ ให้ตรวจสเปกตรัมและวิธีวิเคราะห์ของโครงการ` : undefined,
        combos: p.combos ?? 'aci',
      },
      note: [
        p.wind.method === 'ministerial' ? 'แรงลม: แรงดันขั้นต่ำตามกฎกระทรวงการออกแบบโครงสร้างอาคาร พ.ศ. 2566 ข้อ 17' : p.wind.method === 'dpt1311' ? 'แรงลม: มยผ. 1311-50 วิธีสถิต (Cg 2.0, Cp +0.8/−0.5)' : 'แรงลม: แรงดันที่ผู้ใช้กำหนด',
        p.seismic.method === 'thai' ? 'แผ่นดินไหว: มยผ. 1301/1302-61 วิธีแรงสถิตเทียบเท่า' : 'แผ่นดินไหว: ค่า Cs ที่ผู้ใช้กำหนด',
        p.combos === 'thai2566' ? 'การรวมน้ำหนัก: กฎกระทรวง พ.ศ. 2566 ข้อ 7 (1.4D + 1.7L) ใช้คู่กับ φ ของ ACI 318-19 ซึ่งให้ผลอนุรักษ์กว่า' : 'การรวมน้ำหนัก: ACI 318-19',
      ].join(' · '),
    },
  };
}

