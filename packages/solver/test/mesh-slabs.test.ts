import { describe, expect, it } from 'vitest';
import { analyze, applyOps, defaultBuilding, equilibriumChecks, generateBuilding, type Op, type PtSlabLayout } from '../src';

const frame = () => generateBuilding({
  ...defaultBuilding, xSpans: [4, 4], ySpans: [4], storyHeights: [3.5], diaphragm: false,
  cantilever: { xNeg: 0, xPos: 0, yNeg: 0, yPos: 0 },
});
const reaction = (result: ReturnType<typeof analyze>, id: string) =>
  Object.values(result.cases[id].reactions).reduce((sum, f) => sum + f[2], 0);
const layout: PtSlabLayout = {
  system: 'flat-slab', applyFrameLoads: true, drop: { x: 1, y: 1, depth: 0.18 },
  x: { layout: 'banded', tendons: 5, force: 96, profile: [{ station: 0, height: 0.12 }, { station: 0.43, height: 0.04 }, { station: 1, height: 0.11 }] },
  y: { layout: 'uniform', tendons: 4, force: 87, profile: [{ station: 0, height: 0.12 }, { station: 0.48, height: 0.035 }, { station: 1, height: 0.12 }] },
};

describe('conforming floor model', () => {
  it('preserves gravity, shares the common edge and splits beams with persistent source identifiers', () => {
    const base = frame();
    const ids = base.meta!.slabs!.map((p) => p.id);
    const { model, warnings } = applyOps(base, [
      { op: 'slabMesh', ids: [ids[0]], mesh: { size: 1.4 } },
      { op: 'slabMesh', ids: [ids[1]], mesh: { size: 0.85, refine: true } },
    ]);
    expect(warnings).toEqual([]);
    expect(model.shells!.length).toBeGreaterThan(50);
    expect(model.members.some((m) => m.meshParent && m.id !== m.meshParent)).toBe(true);
    expect(model.memberLoads.some((l) => ids.includes(l.src ?? ''))).toBe(false);
    const common = new Set(model.nodes.filter((n) => n.x === 4 && n.z === 3.5).map((n) => n.id));
    const edge = (id: string) => [...new Set(model.shells!.filter((s) => s.panel === id).flatMap((s) => s.nodes).filter((n) => common.has(n)))].sort();
    expect(edge(ids[0])).toEqual(edge(ids[1]));
    const r = analyze(model, undefined, { solver: 'sparse' });
    expect(equilibriumChecks(model, r).every((x) => x.ok)).toBe(true);
    for (const id of ['DL', 'SDL', 'LL']) expect(reaction(r, id)).toBeCloseTo(reaction(analyze(base), id), 6);
  });

  it('transfers PT into a beamless floor, including extra thickness and balanced eccentric anchor forces', () => {
    const base = frame();
    const panel = base.meta!.slabs![0];
    const frames: Op = { op: 'delete', members: base.members.filter((member) => member.kind === 'beam').map((m) => m.id) };
    const operations: Op[] = [
      frames,
      { op: 'slabDelete', ids: base.meta!.slabs!.map((item) => item.id) },
      { op: 'slab', ...panel, id: 'PT1', type: 'post-tensioned', t: 0.15, sdl: 1.5, ll: 2, mesh: { size: 0.8, refine: true } },
      { op: 'ptLayout', slab: 'PT1', layout },
      { op: 'assignSlabLoad', slab: 'PT1', case: 'LL', q: 1 },
    ];
    const { model, warnings } = applyOps(base, operations);
    expect(warnings).toEqual([]);
    expect(model.members.every((m) => m.kind === 'column')).toBe(true);
    expect(model.shells?.some((s) => Math.abs(s.thickness - 0.33) < 1e-10 && s.midOffset === -0.09)).toBe(true);
    const byId = new Map(model.nodes.map((n) => [n.id, n]));
    const net = [0, 0, 0, 0, 0, 0];
    const loads = model.nodalLoads.filter((l) => l.case === 'PT');
    expect(loads.length).toBeGreaterThan(4);
    for (const { node, F: [fx, fy, fz, mx, my, mz] } of loads) {
      const { x, y, z } = byId.get(node)!;
      [fx, fy, fz, mx + y * fz - z * fy, my + z * fx - x * fz, mz + x * fy - y * fx].forEach((v, i) => { net[i] += v; });
    }
    net.forEach((value) => expect(value).toBeCloseTo(0, 7));
    const r = analyze(model);
    const supportedColumns = Object.values(r.cases.LL.reactions).filter((f) => f[2] > 0.01);
    expect(supportedColumns).toHaveLength(4);
    expect(reaction(r, 'LL')).toBeCloseTo(48, 7);
    expect(reaction(r, 'DL')).toBeCloseTo(6 * 0.4 * 0.4 * 3.5 * 24 + 16 * 0.15 * 24 + 1 * 0.18 * 24, 7);
    expect(Object.values(r.cases.PT.shells!).some((f) => Math.abs(f[0]) > 1)).toBe(true);
  });

  it('keeps existing slab geometry when the edit is replayed without Shell settings', () => {
    const base = frame();
    const id = base.meta!.slabs![0].id;
    const input: Op = { op: 'slabMesh', ids: [id], mesh: { size: 0.5 } };
    const removed: Op = { op: 'slabMesh', ids: [id], mesh: null };
    const a = applyOps(base, [input]).model;
    const b = applyOps(base, [input, removed]).model;
    expect(a.shells!.length).toBeGreaterThan(0);
    expect(b.shells).toBeUndefined();
    expect(b.members.map((m) => m.id)).toEqual(base.members.map((m) => m.id));
  });

  it('converges the centre deflection of a beamless PT slab under mesh refinement', () => {
    const base = generateBuilding({ ...defaultBuilding, xSpans: [4], ySpans: [4], storyHeights: [3.5], diaphragm: false,
      cantilever: { xNeg: 0, xPos: 0, yNeg: 0, yPos: 0 } });
    const panel = base.meta!.slabs![0];
    base.nodes.push({ id: 'probe', x: 2, y: 2, z: 3.5 });
    const widths = [1, 0.5, 0.25, 0.2];
    const response = widths.map((size) => {
      const { model, warnings } = applyOps(base, [
        { op: 'delete', members: base.members.filter((m) => m.kind === 'beam').map((m) => m.id) },
        { op: 'slabDelete', ids: [panel.id] },
        { op: 'slab', ...panel, id: 'PT2', type: 'post-tensioned', t: 0.2, sdl: 0, ll: 0, mesh: { size } },
        { op: 'ptLayout', slab: 'PT2', layout: { ...layout, system: 'flat-plate', drop: undefined } },
      ]);
      expect(warnings).toEqual([]);
      const result = analyze(model, undefined, { solver: 'sparse' });
      const probe = model.nodes.findIndex((n) => n.id === 'probe');
      return result.cases.PT.disp[probe * 6 + 2];
    });
    const reference = response[3];
    expect(Math.abs(reference)).toBeGreaterThan(1e-6);
    expect(Math.abs(response[2] - reference)).toBeLessThan(Math.abs(response[0] - reference));
    expect(Math.abs((response[2] - reference) / reference)).toBeLessThan(0.05);
  });

  it('includes newly meshed floor mass in a whole-floor rigid diaphragm for accidental torsion', () => {
    const base = generateBuilding({ ...defaultBuilding, xSpans: [4], ySpans: [4], storyHeights: [3.5],
      cantilever: { xNeg: 0, xPos: 0, yNeg: 0, yPos: 0 }, diaphragm: true });
    const panel = base.meta!.slabs![0];
    const { model, warnings } = applyOps(base, [{ op: 'slabMesh', ids: [panel.id], mesh: { size: 1.5 } }]);
    expect(warnings).toEqual([]);
    const diaphragm = new Set(model.diaphragms![0].nodes);
    expect(diaphragm.size).toBeGreaterThan(base.diaphragms![0].nodes.length);
    expect(model.shells!.every((shell) => shell.nodes.every((joint) => diaphragm.has(joint)))).toBe(true);
    const result = analyze(model, undefined, { solver: 'sparse', modal: { count: 6, accidentalTorsion: true } });
    expect(Object.keys(result.eccentricModal ?? {})).toHaveLength(4);
  });
});
