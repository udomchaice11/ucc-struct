import { describe, expect, it } from 'vitest';
import {
  analyze, applyOps, autoGroups, benchmarks, defaultBuilding, designAll, flexureAs, floorModel, generateBuilding,
  interaction, mCapacity, memberStations, ModelError, phiMn, relErr, Skyline,
} from '../src';

describe('skyline LDLᵀ', () => {
  it('matches a dense solve on a random SPD matrix', () => {
    const n = 8;
    const A: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
    const B = Array.from({ length: n }, () => Array.from({ length: n }, rnd));
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      let s = i === j ? n : 0;
      for (let k = 0; k < n; k++) s += B[i][k] * B[j][k];
      A[i][j] = s;
    }
    const K = new Skyline(new Int32Array(n));
    for (let j = 0; j < n; j++) for (let i = 0; i <= j; i++) K.add(i, j, A[i][j]);
    const x0 = Array.from({ length: n }, (_, i) => i + 1);
    const b = new Float64Array(n);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) b[i] += A[i][j] * x0[j];
    K.factor();
    K.solve(b);
    for (let i = 0; i < n; i++) expect(b[i]).toBeCloseTo(x0[i], 9);
  });
});

describe('benchmarks against closed-form solutions', () => {
  for (const bm of benchmarks) {
    it(bm.title, () => {
      for (const item of bm.run()) {
        expect(relErr(item.computed, item.expected), `${item.label}: ${item.computed} vs ${item.expected}`).toBeLessThan(1e-4);
      }
    });
  }
});

describe('model checks', () => {
  it('reports a mechanism instead of returning garbage', () => {
    const m = generateBuilding(defaultBuilding);
    m.supports = [];
    expect(() => analyze(m)).toThrow(ModelError);
  });

  it('builds the default building with all load cases and combos', () => {
    const m = generateBuilding(defaultBuilding);
    const r = analyze(m);
    expect(r.stats.members).toBe(116);
    expect(m.cases.map((c) => c.id)).toEqual(['DL', 'SDL', 'LL', 'WX', 'WY', 'EX', 'EY']);
    expect(Object.keys(r.combos).length).toBe(2 + 16 + 1);
    // with rigid diaphragms each floor has 3 master equations
    expect(r.stats.equations).toBe(48 * 3 + 4 * 3);
  });

  it('seismic forces add up to Cs × W', () => {
    const m = generateBuilding(defaultBuilding);
    const V = m.nodalLoads.filter((l) => l.case === 'EX').reduce((s, l) => s + l.F[0], 0);
    const W = (m.meta!.seismicWeight ?? []).reduce((s, v) => s + v, 0);
    expect(relErr(V, defaultBuilding.seismic.cs * W)).toBeLessThan(1e-9);
  });
});

describe('model edits', () => {
  const base = generateBuilding({ ...defaultBuilding, diaphragm: false });
  const sumRz = (m: ReturnType<typeof generateBuilding>) => Object.values(analyze(m).cases.DL.reactions).reduce((s, r) => s + r[2], 0);

  it('dividing beams keeps loads and results', () => {
    const id = 'B-AB/1-2F';
    const { model } = applyOps(base, [{ op: 'divide', members: [id], n: 3 }]);
    expect(model.members.filter((m) => m.id.startsWith(id)).length).toBe(3);
    expect(relErr(sumRz(model), sumRz(base))).toBeLessThan(1e-9);
    const r0 = analyze(base).cases.DL, r1 = analyze(model).cases.DL;
    const s0 = memberStations(base, r0, id, 4, true);
    const mid = memberStations(model, r1, `${id}.2`, 2, true);
    expect(relErr(mid.defl[0][2], s0.defl[1][2])).toBeLessThan(1e-6);
  });

  it('merging the pieces back restores the member', () => {
    const id = 'B-AB/1-2F';
    const { model } = applyOps(base, [{ op: 'divide', members: [id], n: 2 }, { op: 'merge', a: id, b: `${id}.2` }]);
    expect(model.members.length).toBe(base.members.length);
    expect(relErr(sumRz(model), sumRz(base))).toBeLessThan(1e-9);
  });

  it('a column on a beam splits beams above and carries load down', () => {
    const { model, warnings } = applyOps(base, [{ op: 'columnOnBeam', member: 'B-AB/2-2F', at: 0.5, b: 0.3, h: 0.3 }]);
    expect(warnings).toEqual([]);
    expect(model.members.filter((m) => m.id.startsWith('CB-')).length).toBe(3);
    expect(Number.isFinite(sumRz(model))).toBe(true);
  });

  it('releasing beam ends removes end moments', () => {
    const id = 'B-AB/1-2F';
    const { model } = applyOps(base, [{ op: 'release', members: [id], end: 'both', dofs: ['M3'], on: true }]);
    const st = memberStations(model, analyze(model).cases.DL, id, 11, false);
    expect(Math.abs(st.M3[0])).toBeLessThan(1e-6);
    expect(Math.abs(st.M3[10])).toBeLessThan(1e-6);
  });

  it('groups by type and story', () => {
    const g = autoGroups(base);
    expect(g.find((x) => x.name === 'เสาทั้งหมด')!.members.length).toBe(48);
    expect(g.find((x) => x.name === 'ชั้น 2F')!.members.length).toBe(29);
  });

  it('floor grid analysis runs in XY', () => {
    const f = floorModel(base, 3.5);
    const r = analyze(f);
    expect(f.analysis?.dim).toBe('XY');
    expect(Object.keys(r.combos)).toContain('U2');
  });
});

describe('concrete design', () => {
  it('flexure: provided steel reproduces the demand', () => {
    const b = 300, d = 540, fc = 24, fy = 390, Mu = 150;
    const f = flexureAs(Mu, b, d, fc, fy);
    expect(f.ok).toBe(true);
    expect(relErr(phiMn(f.As, b, d, fc, fy), Mu)).toBeLessThan(1e-6);
  });

  it('column: pure axial capacity matches 0.8·φ·P0', () => {
    const b = 400, h = 400, Ab = 314.16, bars: [number, number][] = [[-140, -140], [140, -140], [-140, 140], [140, 140]];
    const { Pmax, pts } = interaction(b, h, bars, Ab, 24, 390);
    const P0 = 0.85 * 24 * (b * h - 4 * Ab) + 390 * 4 * Ab;
    expect(relErr(Pmax, (0.8 * 0.65 * P0) / 1000)).toBeLessThan(1e-9);
    expect(mCapacity(pts, 0)).toBeGreaterThan(0);
  });

  it('designs the whole default building', () => {
    const m = generateBuilding(defaultBuilding);
    const d = designAll(m, analyze(m));
    expect(d.beams.length).toBe(68);
    expect(d.columns.length).toBe(48);
    expect(d.footings.length).toBe(12);
    expect(d.slabs.length).toBeGreaterThan(20);
    expect(d.beams.every((b) => b.barsBot.n >= 2)).toBe(true);
  });
});

describe('stair op', () => {
  it('adds the flight reaction to the supporting beam and the base reaction grows by the same total', async () => {
    const { applyOps, stairLoads, generateBuilding, defaultBuilding, analyze } = await import('../src');
    const base = generateBuilding({ ...defaultBuilding, xSpans: [6], ySpans: [5], storyHeights: [3.5], wind: { ...defaultBuilding.wind, method: 'none' } });
    const beam = base.members.find((m) => m.kind === 'beam')!;
    const o = { op: 'stair' as const, members: [beam.id], span: 3, t: 0.15, riser: 0.17, tread: 0.25, finish: 1, ll: 3 };
    const { model } = applyOps(base, [o]);
    const L = 6;
    const s = stairLoads(o);
    const r0 = analyze(base).cases.LL, r1 = analyze(model).cases.LL;
    const sum = (r: typeof r0) => Object.values(r.reactions).reduce((acc, v) => acc + v[2], 0);
    expect(sum(r1) - sum(r0)).toBeCloseTo(s.wL * L, 6);
    expect(s.dl).toBeGreaterThan(5);
  });
});

describe('rigid end offsets', () => {
  it('cantilever with a rigid zone at the support: δ = P(L−a)³/3EI, base moment = P·L', async () => {
    const { analyze, rectSection } = await import('../src');
    const E = 2e8, L = 4, a = 1, P = 10;
    const sec = rectSection('S', 'S', 0.3, 0.5);
    const model = {
      version: 1 as const, name: 't', units: 'kN-m' as const,
      nodes: [{ id: 'A', x: 0, y: 0, z: 0 }, { id: 'B', x: L, y: 0, z: 0 }],
      members: [{ id: 'M', i: 'A', j: 'B', section: 'S', material: 'S', kind: 'beam' as const, offset: { i: [a, 0, 0] as [number, number, number] } }],
      materials: [{ id: 'S', name: 's', E, G: E / 2.6, gamma: 0 }],
      sections: [sec],
      supports: [{ node: 'A', fix: [true, true, true, true, true, true] as [boolean, boolean, boolean, boolean, boolean, boolean] }],
      cases: [{ id: 'P', name: 'P', kind: 'other' as const }],
      nodalLoads: [{ case: 'P', node: 'B', F: [0, 0, -P, 0, 0, 0] as [number, number, number, number, number, number] }],
      memberLoads: [], combos: [],
    };
    const r = analyze(model).cases.P;
    const EI = E * sec.I33;
    expect(r.disp[6 + 2]).toBeCloseTo((-P * (L - a) ** 3) / (3 * EI), 9);
    expect(Math.abs(r.reactions.A[4])).toBeCloseTo(P * L, 6);
  });

  it('dropped beams keep vertical equilibrium and reduce the frame drift', async () => {
    const { analyze, applyOps, generateBuilding, defaultBuilding } = await import('../src');
    const base = generateBuilding({ ...defaultBuilding, xSpans: [6, 6], ySpans: [5], storyHeights: [3.5, 3.5] });
    const beams = base.members.filter((m) => m.kind === 'beam' && m.id.endsWith('-2F')).map((m) => m.id);
    const { model } = applyOps(base, [{ op: 'drop', members: beams, dz: 0.5 }]);
    expect(model.members.find((m) => m.id === beams[0])!.offset!.i).toEqual([0, 0, -0.5]);
    const sumZ = (m: typeof model, c: string) => Object.values(analyze(m).cases[c].reactions).reduce((s, v) => s + v[2], 0);
    expect(sumZ(model, 'LL')).toBeCloseTo(sumZ(base, 'LL'), 6);
    const top = (m: typeof model) => { const r = analyze(m).cases.EX; const i = m.nodes.findIndex((n) => n.id === 'A1-2F'); return r.disp[i * 6]; };
    expect(Math.abs(top(model))).toBeLessThan(Math.abs(top(base)));
  });
});

describe('drawing, colours, line loads and design groups', () => {
  it('draws a secondary beam that lands on the midspan of two beams and splits them', async () => {
    const { applyOps, generateBuilding, defaultBuilding, analyze } = await import('../src');
    const base = generateBuilding({ ...defaultBuilding, xSpans: [6], ySpans: [5], storyHeights: [3.5] });
    const draw = { op: 'addMember' as const, kind: 'beam' as const, p1: [3, 0, 3.5] as [number, number, number], p2: [3, 5, 3.5] as [number, number, number], size: [0.25, 0.5] as [number, number] };
    const step1 = applyOps(base, [draw]);
    expect(step1.warnings).toEqual([]);
    const added = step1.model.members.find((m) => !base.members.some((q) => q.id === m.id) && m.section !== 'BEAM' && m.kind === 'beam')!;
    expect(added).toBeTruthy();
    expect(step1.model.members.filter((m) => m.kind === 'beam').length).toBe(4 + 2 + 1);
    const { model, warnings } = applyOps(base, [draw, { op: 'lineLoad', members: [added.id], case: 'SDL', w: -5 }, { op: 'color', members: [added.id], color: '#ff8800' }]);
    expect(warnings).toEqual([]);
    expect(model.members.find((m) => m.id === added.id)!.color).toBe('#ff8800');
    const sumZ = (mm: typeof model) => Object.values(analyze(mm).cases.SDL.reactions).reduce((s2, v) => s2 + v[2], 0);
    expect(sumZ(model) - sumZ(step1.model)).toBeCloseTo(5 * 5, 6);
  });

  it('a design group gives every member the same bars, governed by the worst member', async () => {
    const { applyOps, generateBuilding, defaultBuilding, analyze, designAll } = await import('../src');
    const base = generateBuilding(defaultBuilding);
    const ids = base.members.filter((m) => m.kind === 'beam' && m.id.endsWith('-2F') && m.id.includes('/1-')).map((m) => m.id);
    const { model } = applyOps(base, [{ op: 'designGroup', name: 'B1', members: ids }]);
    const a = analyze(model);
    const ds = designAll(model, a);
    const g = ds.groups.find((x) => x.name === 'B1')!;
    expect(g.members.length).toBe(ids.length);
    const solo = designAll(base, analyze(base));
    const worst = Math.max(...ids.map((id) => solo.beams.find((b) => b.id === id)!.top.i));
    expect(g.beam!.top.i).toBeGreaterThanOrEqual(worst - 1e-9);
    const labels = new Set(ds.beams.filter((b) => ids.includes(b.id)).map((b) => `${b.barsTopI.label}|${b.barsBot.label}|${b.mark}`));
    expect(labels.size).toBe(1);
  });

  it('custom grid and story names flow into ids', async () => {
    const { generateBuilding, defaultBuilding } = await import('../src');
    const m = generateBuilding({ ...defaultBuilding, xSpans: [6], ySpans: [5], storyHeights: [3, 3], xLabels: ['X1', 'X2'], yLabels: ['Y1', 'Y2'], storyNames: ['GL', 'L2', 'RF'] });
    expect(m.nodes.some((n) => n.id === 'X1Y1-L2')).toBe(true);
    expect(m.meta!.stories!.map((s) => s.name)).toEqual(['GL', 'L2', 'RF']);
  });
});

describe('drawing across beams', () => {
  it('a beam drawn across a beam is split and connected at the crossing', async () => {
    const { applyOps, generateBuilding, defaultBuilding, analyze } = await import('../src');
    const base = generateBuilding({ ...defaultBuilding, xSpans: [6, 6], ySpans: [5, 5], storyHeights: [3.5] });
    const { model, warnings } = applyOps(base, [{ op: 'addMember', kind: 'beam', p1: [3, 0, 3.5], p2: [3, 10, 3.5], size: [0.25, 0.5] }]);
    expect(warnings).toEqual([]);
    // the new beam lands on grid 1 and 3 beams at its ends and crosses the grid 2 beam: 3 host splits, new beam in 2 pieces
    expect(model.members.filter((m) => m.kind === 'beam').length).toBe(12 + 3 + 2);
    expect(() => analyze(model)).not.toThrow();
  });
});

describe('workspace operations', () => {
  it('replaces individual assignments in one batch while preserving transferred and legacy loads', () => {
    const base = generateBuilding(defaultBuilding);
    const ids = base.members.filter((item) => item.kind === 'beam').slice(0, 2).map((item) => item.id);
    const keep = base.memberLoads.filter((item) => item.case === 'SDL' && ids.includes(item.member));
    const assign = { op: 'assignFrameLoads', members: ids, case: 'SDL', w: -2.5 } as const;
    const { model } = applyOps(base, [assign, { ...assign, w: -3 }]);
    expect(model.memberLoads.filter((item) => item.assignment === 'frame')).toEqual(ids.map((id) => ({ case: 'SDL', member: id, dir: 'GZ', w: -3, assignment: 'frame' })));
    for (const row of keep) expect(model.memberLoads).toContainEqual(row);
    expect(applyOps(base, [assign, { ...assign, w: 0 }]).model.memberLoads).toEqual(base.memberLoads);
  });

  it('moves selected joints into a named rigid diaphragm and rejects mixed story joints', () => {
    const base = generateBuilding({ ...defaultBuilding, diaphragm: false });
    const at = (z: number) => base.nodes.filter((node) => node.z === z).slice(0, 4).map((node) => node.id);
    const first = base.meta!.stories![1].z, second = base.meta!.stories![2].z;
    const joints = at(first);
    const { model, warnings } = applyOps(base, [
      { op: 'diaphragm', id: 'D-A', nodes: joints, on: true },
      { op: 'diaphragm', id: 'D-B', nodes: joints.slice(2), on: true },
      { op: 'diaphragm', id: 'D-A', nodes: at(second).slice(0, 2), on: true },
    ]);
    expect(warnings).toHaveLength(1);
    expect(model.diaphragms).toEqual([{ id: 'D-A', nodes: joints.slice(0, 2) }, { id: 'D-B', nodes: joints.slice(2) }]);
  });

  it('replicates framing, area loads and original assignments atomically', () => {
    const base = generateBuilding({ ...defaultBuilding, modelSource: 'manual', xSpans: [4], ySpans: [4], storyHeights: [3, 4] });
    const corners = [[0, 0], [4, 0], [4, 4], [0, 4]];
    const ops = corners.map(([x, y], i) => {
      const [a, b] = corners[(i + 1) % corners.length];
      return { op: 'addMember' as const, kind: 'beam' as const, p1: [x, y, 3] as [number, number, number], p2: [a, b, 3] as [number, number, number], size: [0.25, 0.5] as [number, number] };
    });
    const first = applyOps(base, ops).model;
    const members = first.members.map((m) => m.id);
    const setup: Parameters<typeof applyOps>[1] = [
      ...ops,
      { op: 'slab', id: 'SOURCE', x0: 0, y0: 0, x1: 4, y1: 4, z: 3, type: 'one-way-x', t: 0.12, sdl: 1, ll: 2 },
      { op: 'assignFrameLoads', members, case: 'SDL', w: -4 },
      { op: 'assignSlabLoad', slab: 'SOURCE', case: 'LL', q: 1.5 },
    ];
    const copy = { op: 'replicateStory', members, from: 3, to: 7, loads: true, slabs: true } as const;
    const { model, warnings } = applyOps(base, [...setup, copy]);
    expect(warnings).toEqual([]);
    expect(model.members).toHaveLength(8);
    const destination = model.meta!.slabs!.find((panel) => panel.z === 7)!;
    expect(destination.extraLoads?.LL).toBe(1.5);
    expect(model.memberLoads.filter((load) => load.assignment === 'frame')).toHaveLength(8);
    expect(model.memberLoads.filter((load) => load.src === destination.id && load.case === 'LL').reduce((sum, load) => sum - load.w * 4, 0)).toBeCloseTo(56);
    const repeated = applyOps(base, [...setup, copy, copy]);
    expect(repeated.warnings).toHaveLength(1);
    expect(repeated.model.members).toEqual(model.members);
    expect(repeated.model.memberLoads).toEqual(model.memberLoads);
  });

  it('traces the beam demand used for design to a solved combination and station', () => {
    const model = generateBuilding(defaultBuilding);
    const result = analyze(model);
    const beam = designAll(model, result).beams.find((d) => !!d.governing?.Vu)!;
    const trace = beam.governing!.Vu!;
    const stations = memberStations(model, result.combos[trace.combo], trace.member, 21, false, () => [trace.station]);
    expect(Math.abs(stations.V2[stations.s.indexOf(trace.station)])).toBeCloseTo(beam.Vu);
    const defl = beam.governing?.defl;
    if (defl) expect(model.combos.find((item) => item.id === defl.combo)?.kind).toBe('service');
  });
});
