// Slab panels drawn on a floor: the panel load goes to the beams on its edges by the tributary (45°) method.
import type { MemberLoad, Model, SlabPanel } from './types';

const TOL = 1e-3;

export interface Bay { x0: number; y0: number; x1: number; y1: number }

export function findSlabGridBay(model: Model, x: number, y: number): Bay | null {
  const bounds = (grid: number[], value: number) => [Math.max(...grid.filter((v) => v <= value)), Math.min(...grid.filter((v) => v >= value))];
  const [x0, x1] = bounds((model.meta?.gridX ?? []).map((g) => g.x), x);
  const [y0, y1] = bounds((model.meta?.gridY ?? []).map((g) => g.y), y);
  return [x0, x1, y0, y1].every(Number.isFinite) && x1 - x0 >= 0.1 && y1 - y0 >= 0.1 ? { x0, x1, y0, y1 } : null;
}

export function slabLoadForCase(panel: SlabPanel, caseId: string): number {
  const cases = panel.cases ?? { dead: 'DL', sdl: 'SDL', live: 'LL' };
  const sdl = panel.sdl ?? 0;
  return (caseId === cases.dead ? panel.dead - sdl : 0)
    + (caseId === cases.sdl ? sdl : 0)
    + (caseId === cases.live ? panel.live : 0)
    + (panel.extraLoads?.[caseId] ?? 0);
}

/** Horizontal beams on level z as segments. */
function levelBeams(m: Model, z: number) {
  const nodes = new Map(m.nodes.map((n) => [n.id, n]));
  const out: { id: string; x1: number; y1: number; x2: number; y2: number }[] = [];
  for (const b of m.members) {
    if (b.kind === 'column') continue;
    const p = nodes.get(b.i), q = nodes.get(b.j);
    if (!p || !q || Math.abs(p.z - z) > TOL || Math.abs(q.z - z) > TOL) continue;
    out.push({ id: b.id, x1: p.x, y1: p.y, x2: q.x, y2: q.y });
  }
  return out;
}

/** The smallest rectangle of beams around the point (x, y) on level z. */
export function findBay(m: Model, x: number, y: number, z: number): Bay | null {
  const beams = levelBeams(m, z);
  let y0 = -Infinity, y1 = Infinity, x0 = -Infinity, x1 = Infinity;
  for (const b of beams) {
    if (Math.abs(b.y1 - b.y2) < TOL && Math.min(b.x1, b.x2) - TOL <= x && x <= Math.max(b.x1, b.x2) + TOL) {
      if (b.y1 <= y && b.y1 > y0) y0 = b.y1;
      if (b.y1 >= y && b.y1 < y1) y1 = b.y1;
    }
    if (Math.abs(b.x1 - b.x2) < TOL && Math.min(b.y1, b.y2) - TOL <= y && y <= Math.max(b.y1, b.y2) + TOL) {
      if (b.x1 <= x && b.x1 > x0) x0 = b.x1;
      if (b.x1 >= x && b.x1 < x1) x1 = b.x1;
    }
  }
  if (![x0, x1, y0, y1].every(Number.isFinite) || x1 - x0 < 0.1 || y1 - y0 < 0.1) return null;
  return { x0, y0, x1, y1 };
}

/**
 * Edge line loads (kN/m, global −Z) of a panel carrying q (kN/m²):
 * two-way → trapezoids/triangles from 45° lines; one-way-x → the two edges at x0 and x1; one-way-y → the edges at y0 and y1.
 * Returns member loads for every beam lying on an edge, split at the trapezoid corners.
 */
type PanelGeometry = Pick<SlabPanel, 'x0' | 'y0' | 'x1' | 'y1' | 'z' | 'type'>;

export function panelEdgeLoads(m: Model, p: PanelGeometry, q: number, caseId: string, src: string) {
  return edgeLoads(levelBeams(m, p.z), p, q, caseId, src);
}

export function unsupportedSlabEdges(model: Model) {
  const floors = new Map<number, ReturnType<typeof levelBeams>>();
  return (model.meta?.slabs ?? []).flatMap((slab) => {
    if (slab.type === 'cantilever' || slab.mesh) return [];
    let beams = floors.get(slab.z);
    if (!beams) { beams = levelBeams(model, slab.z); floors.set(slab.z, beams); }
    const { missing } = edgeLoads(beams, slab, 0, '', slab.id);
    return missing.length ? [{ id: slab.id, edges: missing }] : [];
  });
}

function edgeLoads(beams: ReturnType<typeof levelBeams>, p: PanelGeometry, q: number, caseId: string, src: string): { loads: MemberLoad[]; missing: string[] } {
  const lx = p.x1 - p.x0, ly = p.y1 - p.y0;
  const r = Math.min(lx, ly) / 2;
  const loads: MemberLoad[] = [];
  const missing: string[] = [];
  // Each edge: fixed coordinate, axis along it, range, peak intensity, and ramp length
  const edges: { name: string; along: 'x' | 'y'; at: number; s0: number; s1: number; peak: number; ramp: number }[] = [];
  if (p.type === 'two-way' || p.type === 'post-tensioned') {
    edges.push({ name: 'y0', along: 'x', at: p.y0, s0: p.x0, s1: p.x1, peak: q * r, ramp: r }, { name: 'y1', along: 'x', at: p.y1, s0: p.x0, s1: p.x1, peak: q * r, ramp: r });
    edges.push({ name: 'x0', along: 'y', at: p.x0, s0: p.y0, s1: p.y1, peak: q * r, ramp: r }, { name: 'x1', along: 'y', at: p.x1, s0: p.y0, s1: p.y1, peak: q * r, ramp: r });
  } else if (p.type === 'one-way-x' || (p.type === 'plank' && lx <= ly)) {
    edges.push({ name: 'x0', along: 'y', at: p.x0, s0: p.y0, s1: p.y1, peak: (q * lx) / 2, ramp: 0 }, { name: 'x1', along: 'y', at: p.x1, s0: p.y0, s1: p.y1, peak: (q * lx) / 2, ramp: 0 });
  } else {
    edges.push({ name: 'y0', along: 'x', at: p.y0, s0: p.x0, s1: p.x1, peak: (q * ly) / 2, ramp: 0 }, { name: 'y1', along: 'x', at: p.y1, s0: p.x0, s1: p.x1, peak: (q * ly) / 2, ramp: 0 });
  }
  for (const e of edges) {
    const w = (s: number) => {
      if (e.ramp <= 0) return e.peak;
      const d = Math.min(s - e.s0, e.s1 - s);
      return e.peak * Math.max(0, Math.min(1, d / e.ramp));
    };
    const cuts = [e.s0, e.s1, e.s0 + e.ramp, e.s1 - e.ramp].filter((v) => v >= e.s0 - TOL && v <= e.s1 + TOL);
    let covered = 0;
    for (const b of beams) {
      const onEdge = e.along === 'x'
        ? Math.abs(b.y1 - e.at) < TOL && Math.abs(b.y2 - e.at) < TOL
        : Math.abs(b.x1 - e.at) < TOL && Math.abs(b.x2 - e.at) < TOL;
      if (!onEdge) continue;
      const ci = e.along === 'x' ? b.x1 : b.y1, cj = e.along === 'x' ? b.x2 : b.y2;
      const lo = Math.max(Math.min(ci, cj), e.s0), hi = Math.min(Math.max(ci, cj), e.s1);
      if (hi - lo < TOL) continue;
      covered += hi - lo;
      if (q === 0) continue;
      const pts = [...new Set([lo, hi, ...cuts.filter((c) => c > lo + TOL && c < hi - TOL)])].sort((a, b2) => a - b2);
      const f = (s: number) => (s - ci) / (cj - ci);
      for (let k = 0; k < pts.length - 1; k++) {
        const sa = pts[k], sb = pts[k + 1];
        let a = f(sa), b2 = f(sb), wa = w(sa), wb = w(sb);
        if (a > b2) { [a, b2] = [b2, a]; [wa, wb] = [wb, wa]; }
        if (wa === 0 && wb === 0) continue;
        loads.push({ case: caseId, member: b.id, dir: 'GZ', w: -wa, w2: -wb, a, b: b2, src });
      }
    }
    if (covered < e.s1 - e.s0 - 0.01) missing.push(e.name);
  }
  return { loads, missing };
}
