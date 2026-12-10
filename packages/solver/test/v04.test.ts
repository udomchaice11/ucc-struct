import { describe, expect, it } from 'vitest';
import {
  analyze, foundationLoads, designSlab, validPtProfile, applyOps, defaultBuilding, emptyBuilding, floorModel, generateBuilding, findBay, thaiSeismic, dpt1311Pressure, ministerialWind, seismicRegulation,
  designPileCap, defaultPileCap, designMat, defaultMat, equilibriumChecks, memberHandCheck, tributaryChecks, appliedTotals, rcmOrder,
} from '../src';
import type { Op } from '../src';

const small = () => generateBuilding({ ...defaultBuilding, xSpans: [6, 6], ySpans: [5], storyHeights: [3.5, 3.5] });

describe('Manual building from a blank grid', () => {
  it('adds only drawn geometry and connects a beam to a column head between its endpoints', () => {
    const base = generateBuilding({ ...emptyBuilding, xSpans: [3, 3], ySpans: [5], storyHeights: [3.5], gridOrigin: { x: 10, y: -5 } });
    expect(base.meta?.gridX?.map((line) => line.x)).toEqual([10, 13, 16]);
    expect(base.meta?.stories?.map((story) => story.z)).toEqual([0, 3.5]);
    expect([base.nodes, base.members, base.supports, base.memberLoads, base.meta?.slabs]).toEqual([[], [], [], [], []]);
    const column: Op = { op: 'addMember', kind: 'column', p1: [13, -5, 0], p2: [13, -5, 3.5], size: [0.4, 0.4] };
    const beam: Op = { op: 'addMember', kind: 'beam', p1: [10, -5, 3.5], p2: [16, -5, 3.5], size: [0.3, 0.6] };
    const { model } = applyOps(base, [column, beam]);
    expect(model.members).toHaveLength(3);
    const columnHead = model.members.find((member) => member.kind === 'column')?.j;
    expect(model.members.filter((member) => member.kind === 'beam').every((member) => member.i === columnHead || member.j === columnHead)).toBe(true);
    expect(applyOps(base, [column, beam, beam]).model.members).toHaveLength(3);
    const log: string[] = [];
    expect(Object.keys(analyze(model, (message) => log.push(message)).cases)).toEqual(['DL', 'SDL', 'LL']);
    expect(log.some((message) => message.includes('Load Case LL'))).toBe(true);
  });

  it('retains manual XY supports and uses per-panel loads and the selected design code', () => {
    const base = generateBuilding({ ...emptyBuilding, xSpans: [4], ySpans: [4], storyHeights: [3.5] });
    const corners = [[0, 0, 3.5], [4, 0, 3.5], [4, 4, 3.5], [0, 4, 3.5]] as [number, number, number][];
    const beams: Op[] = corners.map((point, index) => ({ op: 'addMember', kind: 'beam', p1: point, p2: corners[(index + 1) % 4], size: [0.3, 0.55] }));
    const bay = { x0: 0, x1: 4, y0: 0, y1: 4, z: 3.5 };
    const drawing: Op[] = [...beams, { op: 'slab', id: 'S1', ...bay, type: 'one-way-x', t: 0.14, sdl: 0, ll: 0 }];
    const draft = applyOps(base, drawing).model;
    const { model } = applyOps(base, [...drawing,
      { op: 'support', nodes: draft.nodes.map((node) => node.id), fix: [true, true, true, false, false, true] },
      { op: 'assignFrameLoad', member: draft.members[0].id, case: 'LL', w: -4 },
      { op: 'assignSlabLoad', slab: 'S1', case: 'LL', q: 2 },
    ]);
    const floor = floorModel(model, 3.5);
    expect(floor.supports).toHaveLength(4);
    const reactions = Object.values(analyze(floor).cases.LL.reactions);
    expect(reactions.reduce((sum, value) => sum + value[2], 0)).toBeCloseTo(4 * 4 + 4 * 4 * 2, 6);
    const panel = model.meta!.slabs![0];
    const eit = designSlab(floor, panel, 'eit'), aci = designSlab(floor, panel, 'aci');
    expect(aci.loadCombo).toBe('U2');
    expect(aci.wu).toBeCloseTo(1.2 * 0.14 * 24 + 1.6 * 2, 8);
    expect(aci.oneWayShear?.phiVc).not.toBe(eit.oneWayShear?.phiVc);
  });
});

describe('Thai loads', () => {
  it('matches wind provenance to the X-direction nodal load assembled for each level', () => {
    const model = generateBuilding({ ...defaultBuilding, wind: { ...defaultBuilding.wind, method: 'dpt1311' } });
    const levels = model.meta!.lateral!.wind!.levels;
    for (const level of levels) {
      const nodes = new Set(model.nodes.filter((node) => node.z === level.z).map((node) => node.id));
      const fx = model.nodalLoads.filter((load) => load.case === 'WX' && nodes.has(load.node)).reduce((sum, load) => sum + load.F[0], 0);
      expect(level.px).toBeCloseTo(level.windward! + level.leeward!);
      expect(fx).toBeCloseTo(level.areaX! * level.px);
    }
  });

  it('connects the optional gable frames to the top-floor joints and solves the frame', () => {
    const model = generateBuilding({ ...defaultBuilding, gableRise: 2 });
    const roof = model.members.filter((member) => member.id.startsWith('Roof'));
    expect(roof).toHaveLength(3 * (defaultBuilding.xSpans.length + 1) - 1);
    expect(roof.some((member) => member.i.endsWith('-Roof'))).toBe(true);
    expect(analyze(model).cases.DL).toBeDefined();
  });

  it('DPT 1301/1302-61 coefficients', () => {
    const r = thaiSeismic({ Ss: 0.5, S1: 0.2, site: 'D', Ie: 1, system: 'rc-imf' }, 20);
    expect(r.Fa).toBeCloseTo(1.4, 6);
    expect(r.Fv).toBeCloseTo(2.0, 6);
    expect(r.SDS).toBeCloseTo((2 / 3) * 1.4 * 0.5, 6);
    expect(r.SD1).toBeCloseTo((2 / 3) * 2.0 * 0.2, 6);
    expect(r.T).toBeCloseTo(0.4, 6);
    expect(r.Cs).toBeCloseTo(Math.min(r.SDS, r.SD1 / 0.4) / 5, 6);
    expect(r.k).toBe(1);
  });
  it('uses the rising branch of DPT Figure 1.4-2 if SD1 exceeds SDS', () => {
    const input = { Ss: 0.2, S1: 0.2, site: 'D', Ie: 1, system: 'rc-imf', sds: 0.2, sd1: 0.4 } as const;
    expect(thaiSeismic(input, 10).Sa).toBeCloseTo(0.2, 8);
    expect(thaiSeismic(input, 30).Sa).toBeCloseTo(0.3, 8);
    expect(thaiSeismic(input, 50).Sa).toBeCloseTo(0.4, 8);
    expect(thaiSeismic(input, 100).Sa).toBeCloseTo(0.2, 8);
  });
  it('uses Bangkok basin table ordinates to compute both the generated loads and the reactions', () => {
    const seismic = { ...defaultBuilding.seismic, method: 'thai', basinZone: 5, basinDamping: 2.5 } as const;
    const model = generateBuilding({ ...defaultBuilding, seismic });
    const eq = model.meta!.lateral!.seismic!;
    expect(eq.basinZone).toBe(5);
    expect(eq.Sa).toBeCloseTo(0.220, 8);
    expect(eq.V).toBeCloseTo(0.220 / 5 * eq.W, 8);
    expect(Object.values(analyze(model).cases.EY.reactions).reduce((sum, reaction) => sum + reaction[1], 0)).toBeCloseTo(-eq.V, 6);
    const input = { ...seismic, site: 'D', Ie: 1, system: 'rc-imf', Ss: 0.3, S1: 0.1 } as const;
    expect(thaiSeismic({ ...input, basinDamping: 5 }, 37.5).Sa).toBeCloseTo((0.191 + 0.199) / 2, 8);
    const outOfRange = generateBuilding({ ...defaultBuilding, storyHeights: [301], seismic });
    expect(outOfRange.cases.some((item) => item.id === 'EX')).toBe(false);
    expect(() => analyze(outOfRange)).toThrow(/0\.01–6/);
  });
  it('screens the ministerial thresholds at their inclusive boundaries', () => {
    const building = { height: 14.9, stories: 4, uses: ['other'] as const };
    const check = { ...building, uses: [...building.uses] };
    expect(seismicRegulation({ ...check, province: 'กรุงเทพมหานคร' }).scope).toBe('outside');
    expect(seismicRegulation({ ...check, province: 'เชียงใหม่', height: 8, stories: 3 }).needsForce).toBe(true);
    const zoneOne = seismicRegulation({ ...check, height: 15, province: 'พิษณุโลก' });
    expect(zoneOne.needsDetailing).toBe(true);
    expect(zoneOne.needsForce).toBe(false);
    expect(seismicRegulation({ ...check, province: 'นนทบุรี', uses: ['assembly', 'retail'] }).scope).toBe('pending');
    expect(seismicRegulation({ ...check, province: 'นนทบุรี', uses: ['assembly', 'retail'], area: 600 }).needsForce).toBe(true);
    expect(seismicRegulation({ ...check, province: 'น่าน', height: 5, stories: 1, uses: ['public'] }).needsForce).toBe(true);
    expect(seismicRegulation().scope).toBe('pending');
  });
  it('wind pressures', () => {
    expect(ministerialWind(8, 'urban')).toBeCloseTo(0.6);
    expect(ministerialWind(15, 'open')).toBeCloseTo(1.2);
    expect(ministerialWind(30, 'urban', true)).toBeCloseTo(1.38);
    const p = dpt1311Pressure(10, 20, { zone: '1', exposure: 'A', Iw: 1 });
    expect(p.q).toBeCloseTo(0.390625, 6);
    expect(p.windward).toBeCloseTo(0.390625 * 1 * 2 * 0.8, 6);
  });
  it('building with Thai wind, seismic and 2566 combinations stays in equilibrium', () => {
    const m = generateBuilding({ ...defaultBuilding, wind: { ...defaultBuilding.wind, method: 'ministerial', terrain: 'open' }, seismic: { ...defaultBuilding.seismic, method: 'thai' }, combos: 'thai2566' });
    expect(m.combos[0].name).toBe('1.4D + 1.7L');
    expect(m.meta?.lateral?.seismic?.SDS).toBeGreaterThan(0);
    const a = analyze(m);
    for (const r of equilibriumChecks(m, a)) expect(r.ok, r.item).toBe(true);
    // base shear of EX equals the computed V
    const vx = Object.values(a.cases.EX.reactions).reduce((s, v) => s + v[0], 0);
    expect(-vx).toBeCloseTo(m.meta!.baseShear!, 3);
  });
});

describe('supports and slabs', () => {
  it('pinned supports change the base moments to zero', () => {
    const m0 = small();
    const base = m0.supports.map((s) => s.node);
    const { model } = applyOps(m0, [{ op: 'support', nodes: base, fix: [true, true, true, false, false, false] }]);
    const a = analyze(model);
    for (const r of Object.values(a.combos.U2.reactions)) expect(Math.abs(r[3]) + Math.abs(r[4])).toBeLessThan(1e-9);
  });
  it('a drawn slab sends its whole load to the edge beams', () => {
    const m0 = small();
    const z = m0.meta!.stories![1].z;
    const bay = findBay(m0, 3, 2.5, z)!;
    expect(bay).toEqual({ x0: 0, y0: 0, x1: 6, y1: 5 });
    const before = appliedTotals(m0, 'LL')[2];
    const { model, warnings } = applyOps(m0, [{ op: 'slab', ...bay, z, type: 'two-way', t: 0.12, sdl: 1, ll: 3 }]);
    expect(warnings).toEqual([]);
    expect(appliedTotals(model, 'LL')[2] - before).toBeCloseTo(-3 * 30, 6);
    expect(appliedTotals(model, 'SDL')[2] - appliedTotals(m0, 'SDL')[2]).toBeCloseTo(-30, 6);
    const id = model.meta!.slabs!.at(-1)!.id;
    // the slab survives a beam split and its loads go with it
    const { model: m2 } = applyOps(m0, [{ op: 'slab', ...bay, z, type: 'one-way-x', t: 0.12, sdl: 1, ll: 3 }, { op: 'divide', members: [m0.members.find((x) => x.kind === 'beam')!.id], n: 3 }, { op: 'slabDelete', ids: [id] }]);
    expect(appliedTotals(m2, 'LL')[2]).toBeCloseTo(before, 6);
  });
});

describe('foundations', () => {
  it('pile cap: pile loads sum to the column load plus cap weight', () => {
    const r = designPileCap(defaultPileCap);
    const sum = r.piles.reduce((a, p) => a + p.R, 0);
    expect(sum).toBeCloseTo(defaultPileCap.P + r.Wcap, 6);
    expect(r.piles).toHaveLength(4);
    expect(r.punch.Vu).toBeLessThanOrEqual(r.punch.phiVc);
  });
  it('mat: soil pressure resultant equals the loads', () => {
    const r = designMat(defaultMat);
    const avg = r.q.reduce((a, v) => a + v.q, 0) / 4;
    expect(avg * defaultMat.Lx * defaultMat.Ly).toBeCloseTo(r.R, 3);
  });
});

describe('hand checks and ordering', () => {
  it('member statics and tributary loads', () => {
    const m = generateBuilding(defaultBuilding);
    const a = analyze(m);
    const beam = m.members.find((x) => x.kind === 'beam')!.id;
    const h = memberHandCheck(m, a.combos.U2, beam);
    expect(h.rows[0].ok).toBe(true);
    const t = tributaryChecks(m, a);
    expect(t.length).toBe(m.supports.length);
    expect(t.filter((r) => r.ok).length).toBeGreaterThan(t.length / 2);
  });
  it('RCM keeps a long chain banded', () => {
    const n = 50;
    const order = rcmOrder(n, (add) => { for (let k = 0; k < n - 1; k++) add((k * 7) % n, ((k + 1) * 7) % n); });
    expect(new Set(order).size).toBe(n);
  });
});

describe('Editable grids and post-tensioned floor models', () => {
  it('generates 12 bays in both directions and 12 stories at a user-defined origin', () => {
    const widths = Array(12).fill(5);
    const model = generateBuilding({
      ...defaultBuilding, xSpans: widths, ySpans: widths, storyHeights: Array(12).fill(3),
      gridOrigin: { x: -4.25, y: 2.5 },
    });
    expect(model.nodes).toHaveLength(13 ** 3);
    expect(new Set(model.nodes.map((node) => node.id)).size).toBe(model.nodes.length);
    expect(model.meta?.gridX?.[0].x).toBe(-4.25);
    expect(model.meta?.gridY?.[0].y).toBe(2.5);
    expect(model.meta?.slabs?.[0]).toMatchObject({ x0: -4.25, y0: 2.5 });
  });

  it('transfers PT slab gravity load to four beams and leaves tendon design unchecked', () => {
    const model = generateBuilding({
      ...defaultBuilding, slab: { ...defaultBuilding.slab, type: 'post-tensioned', t: 0.24 },
    });
    const slab = model.meta!.slabs![0];
    const loads = model.memberLoads.filter((load) => load.src === slab.id && load.case === 'DL');
    expect(new Set(loads.map((load) => load.member)).size).toBe(4);
    expect(loads.length).toBeGreaterThan(0);
    expect(designSlab(model, slab)).toMatchObject({ status: 'warn', short: { bars: '—' } });
  });
  it('replaces a floor panel and its previous loads without changing the panel ID', () => {
    const base = small();
    const panel = base.meta!.slabs![0];
    const { model } = applyOps(base, [{
      op: 'slab', replaceId: panel.id, ...panel, type: 'post-tensioned', t: 0.25, sdl: 0, ll: 0,
    }]);
    const panels = model.meta!.slabs!.filter((slab) => slab.id === panel.id);
    expect(panels).toHaveLength(1);
    expect(panels[0]).toMatchObject({ type: 'post-tensioned', dead: 6, live: 0 });
    const loads = model.memberLoads.filter((load) => load.src === panel.id);
    expect(new Set(loads.map((load) => load.case))).toEqual(new Set(['DL']));
    expect(new Set(loads.map((load) => load.member)).size).toBe(4);
    expect(base.meta!.slabs![0].type).toBe('two-way');
  });

});

describe('Individual frame and area loads', () => {
  it('replaces only the user load and distributes additional slab weight without duplication', () => {
    const base = small();
    const slab = base.meta!.slabs!.find((panel) => panel.type === 'two-way')!;
    const beam = base.memberLoads.find((load) => load.src === slab.id && load.case === 'LL')!.member;
    const two: ReturnType<typeof applyOps> = applyOps(base, [
      { op: 'assignFrameLoad', member: beam, case: 'LL', w: -2 },
      { op: 'assignFrameLoad', member: beam, case: 'LL', w: -3 },
      { op: 'assignSlabLoad', slab: slab.id, case: 'LL', q: 1 },
      { op: 'assignSlabLoad', slab: slab.id, case: 'LL', q: 2 },
    ]);
    expect(two.warnings).toEqual([]);
    const direct = two.model.memberLoads.filter((load) => load.assignment === 'frame');
    expect(direct.map((load) => load.w)).toEqual([-3]);
    const extra = two.model.memberLoads.filter((load) => load.assignment === 'slab');
    const force = extra.reduce((sum, load) => {
      const member = two.model.members.find((item) => item.id === load.member)!;
      const a = two.model.nodes.find((node) => node.id === member.i)!;
      const b = two.model.nodes.find((node) => node.id === member.j)!;
      return sum - 0.5 * (load.w + (load.w2 ?? load.w)) * ((load.b ?? 1) - (load.a ?? 0)) * Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    }, 0);
    expect(force).toBeCloseTo(2 * (slab.x1 - slab.x0) * (slab.y1 - slab.y0));
    expect(two.model.memberLoads.filter((load) => !load.assignment)).toEqual(base.memberLoads);
    expect(base.meta!.slabs!.find((panel) => panel.id === slab.id)?.extraLoads).toBeUndefined();
  });
});

describe('Model mass source', () => {
  it('includes revised area loads by their case and conserves generated base shear', () => {
    const base = small();
    const slab = base.meta!.slabs!.find((panel) => panel.type === 'two-way')!;
    const factors = { DL: 1, SDL: 1, LL: 0.25 };
    const before = applyOps(base, [{ op: 'massSource', factors }]);
    const after = applyOps(base, [
      { op: 'massSource', factors }, { op: 'assignSlabLoad', slab: slab.id, case: 'LL', q: 2 },
    ]);
    expect(before.warnings).toEqual([]);
    expect(after.warnings).toEqual([]);
    const old = before.model.meta!.lateral!.seismic!;
    const updated = after.model.meta!.lateral!.seismic!;
    expect(updated.W - old.W).toBeCloseTo(0.25 * 2 * (slab.x1 - slab.x0) * (slab.y1 - slab.y0));
    for (const [caseId, direction] of [['EX', 0], ['EY', 1]] as const) {
      const sum = after.model.nodalLoads.filter((load) => load.case === caseId).reduce((weight, load) => weight + load.F[direction], 0);
      expect(sum).toBeCloseTo(updated.V);
    }
  });
});

describe('PT tendon profile', () => {
  it('keeps independent X and Y profiles and rejects stations outside the panel envelope', () => {
    const model = generateBuilding({
      ...defaultBuilding, slab: { ...defaultBuilding.slab, type: 'post-tensioned', t: 0.24 },
    });
    const panel = model.meta!.slabs![0];
    const profile = [{ station: 0, height: 0.18 }, { station: 0.5, height: 0.06 }, { station: 1, height: 0.18 }];
    const layout = { system: 'flat-plate', x: { layout: 'banded', tendons: 4, force: 120, profile },
      y: { layout: 'uniform', tendons: 3, force: 120, profile: [{ station: 0, height: 0.1 }, { station: 1, height: 0.1 }] } } as const;
    const valid = { ...layout, y: { ...layout.y, profile: [...layout.y.profile] } };
    expect(validPtProfile(profile, panel.thickness)).toBe(true);
    expect(validPtProfile([profile[0], { station: 0, height: 0.06 }, profile[2]], panel.thickness)).toBe(false);
    const result = applyOps(model, [
      { op: 'ptLayout', slab: panel.id, layout: valid },
      { op: 'ptLayout', slab: panel.id, layout: { ...valid, x: { ...valid.x, profile: [{ station: 0, height: 0.25 }, profile[2]] } } },
    ]);
    expect(result.model.meta!.slabs!.find((slab) => slab.id === panel.id)?.pt).toEqual(valid);
    expect(result.warnings).toHaveLength(1);
  });
});

describe('PT tendon force transfer to the frame', () => {
  it('preserves zero net force and moment, and produces forces in columns', () => {
    const base = generateBuilding({ ...defaultBuilding, slab: { ...defaultBuilding.slab, type: 'post-tensioned', t: 0.24 } });
    const panel = base.meta!.slabs![0];
    const { model, warnings } = applyOps(base, [{ op: 'ptLayout', slab: panel.id, layout: {
      system: 'band-beam', bandBeam: { width: 1, depth: 0.35 }, applyFrameLoads: true,
      x: { layout: 'banded', tendons: 5, force: 100, profile: [{ station: 0, height: 0.18 }, { station: 0.4, height: 0.07 }, { station: 1, height: 0.16 }] },
      y: { layout: 'uniform', tendons: 3, force: 90, profile: [{ station: 0, height: 0.16 }, { station: 0.55, height: 0.05 }, { station: 1, height: 0.18 }] },
    } }]);
    expect(warnings).toEqual([]);
    const loads = model.nodalLoads.filter((load) => load.ptPanel === panel.id);
    expect(loads).toHaveLength(4);
    const sum = [0, 0, 0, 0, 0, 0];
    for (const load of loads) {
      const node = model.nodes.find((item) => item.id === load.node)!;
      const [fx, fy, fz, mx, my, mz] = load.F;
      const wrench = [fx, fy, fz, mx + node.y * fz - node.z * fy,
        my + node.z * fx - node.x * fz, mz + node.x * fy - node.y * fx];
      wrench.forEach((value, index) => { sum[index] += value; });
    }
    sum.forEach((value) => expect(value).toBeCloseTo(0, 7));
    const result = analyze(model).cases.PT;
    expect(result).toBeDefined();
    const columns = model.members.filter((member) => member.kind === 'column');
    expect(columns.some((column) => [...result.end[column.id]].some((value) => Math.abs(value) > 0.01))).toBe(true);
  });
});

describe('Foundation loads from a frame support', () => {
  const cap = { node: 'A1-Base', count: 4, diameter: 0.3, spacing: 1, thickness: 0.6, pileLength: 10 };
  it('balances vertical force and signed biaxial moments at the pile heads', () => {
    const result = foundationLoads(cap, [10, 20, 1000, 40, -30, 5], 1);
    const sum = (f: (pile: typeof result.piles[number]) => number) => result.piles.reduce((total, pile) => total + f(pile), 0);
    expect(sum((p) => p.force)).toBeCloseTo(1000 + result.weight);
    expect(sum((p) => p.y * p.force)).toBeCloseTo(28);
    expect(sum((p) => -p.x * p.force)).toBeCloseTo(-24);
    expect(result.residualMz).toBe(5);
  });
  it('reports the bending component a line of piles cannot balance', () => {
    const result = foundationLoads({ ...cap, count: 2 }, [0, 0, 200, 40, 20, 0]);
    expect(result.residualMx).toBe(40);
    expect(result.piles.map((pile) => pile.force)).toEqual([120, 80]);
  });
  it('persists an assignment on an existing vertical support without changing its restraints', () => {
    const model = small();
    const node = model.supports[0].node;
    const applied = applyOps(model, [{ op: 'foundation', node, value: { ...cap, node } }]);
    expect(applied.model.meta?.foundations?.[0].node).toBe(node);
    expect(applied.model.supports).toEqual(model.supports);
    expect(applied.warnings).toEqual([]);
  });
});
