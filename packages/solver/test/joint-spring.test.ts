import { describe, expect, it } from 'vitest';
import { analyze, applyOps, ModelError, rectSection, type DOF6, type Model } from '../src';

const free = [false, false, false, false, false, false] as const;
const fixed = [true, true, true, true, true, true] as const;
const E = 200e6, L = 4;
const section = rectSection('S', 'frame', 0.3, 0.4);
function singleBeam(): Model {
  return {
    version: 1, name: 'Joint springs', units: 'kN-m',
    nodes: [{ id: 'A', x: 0, y: 0, z: 0 }, { id: 'B', x: L, y: 0, z: 0 }],
    members: [{ id: 'AB', i: 'A', j: 'B', material: 'M', section: 'S' }],
    materials: [{ id: 'M', name: 'material', E, G: E / 2.6, gamma: 0 }],
    sections: [section], supports: [], cases: [{ id: 'P', kind: 'other', name: 'P' }],
    nodalLoads: [], memberLoads: [], combos: [{ id: 'U', name: '2P', factors: { P: 2 } }],
  };
}

describe('bilateral joint springs', () => {
  it.each(['skyline', 'sparse'] as const)('balances all 6 global force and moment components with %s', (solver) => {
    const model = singleBeam();
    const spring: DOF6 = [10_000, 20_000, 25_000, 4_000, 5_000, 6_000];
    const F: DOF6 = [24, -16, -19, 3, -4, 7];
    model.supports = [{ node: 'A', fix: [...free], spring }];
    model.nodalLoads = [{ node: 'A', case: 'P', F }];
    const result = analyze(model, undefined, { solver });
    for (let q = 0; q < 6; q++) {
      expect(result.cases.P.disp[q]).toBeCloseTo(F[q] / spring[q], 11);
      expect(result.cases.P.reactions.A[q]).toBeCloseTo(-F[q], 8);
      expect(result.combos.U.reactions.A[q]).toBeCloseTo(-2 * F[q], 8);
    }
  });

  it('adds axial flexibility in series with the ground spring', () => {
    const model = singleBeam();
    const K = 80_000, P = 31;
    const edited = applyOps({ ...model, supports: [{ node: 'A', fix: [...fixed] }] }, [
      { op: 'jointSpring', nodes: ['A'], stiffness: [K, 0, 0, 0, 0, 0] },
    ]);
    expect(edited.warnings).toEqual([]);
    expect(edited.model.supports[0].fix).toEqual([false, true, true, true, true, true]);
    edited.model.nodalLoads = [{ node: 'B', case: 'P', F: [P, 0, 0, 0, 0, 0] }];
    const result = analyze(edited.model).cases.P;
    expect(result.disp[0]).toBeCloseTo(P / K, 11);
    expect(result.disp[6]).toBeCloseTo(P / K + P * L / (E * section.A), 11);
    expect(result.reactions.A[0]).toBeCloseTo(-P, 8);
    const pinned = applyOps(edited.model, [{ op: 'support', nodes: ['A'], fix: [false, true, true, false, false, false] }]).model;
    expect(pinned.supports[0].spring).toEqual([K, 0, 0, 0, 0, 0]);
    const cleared = applyOps(edited.model, [{ op: 'jointSpring', nodes: ['A'], stiffness: [0, 0, 0, 0, 0, 0] }]).model;
    expect(cleared.supports[0].spring).toBeUndefined();
    expect(cleared.supports[0].fix).toEqual([false, true, true, true, true, true]);
  });

  it('distributes reactions through a rigid diaphragm', () => {
    const model = singleBeam();
    model.diaphragms = [{ id: 'D', nodes: ['A', 'B'] }];
    const K = 1_000, P = 14;
    const spring: DOF6 = [K, K, K, K, K, K];
    model.supports = [{ node: 'A', fix: [...free], spring }, { node: 'B', fix: [...free], spring }];
    model.nodalLoads = [{ node: 'B', case: 'P', F: [P, 0, 0, 0, 0, 0] }];
    const result = analyze(model, undefined, { solver: 'sparse' }).cases.P;
    expect(result.dia.D.ux).toBeCloseTo(P / (2 * K), 11);
    expect(result.reactions.A[0]).toBeCloseTo(-P / 2, 8);
    expect(result.reactions.B[0]).toBeCloseTo(-P / 2, 8);
    expect(result.dia.D.rz).toBeCloseTo(0, 11);
  });

  it('condenses four pile springs into translation and rocking and restores restraints when removed', () => {
    const base = singleBeam();
    base.supports = [{ node: 'A', fix: [...fixed] }];
    base.nodalLoads = [{ node: 'A', case: 'P', F: [0, 0, -400, 120, -90, 0] }];
    const value = { node: 'A', count: 4, diameter: 0.3, spacing: 2, thickness: 0.6, pileLength: 10, pileAxialStiffness: 10000 };
    const { model, warnings } = applyOps(base, [{ op: 'foundation', node: 'A', value }]);
    expect(warnings).toEqual([]);
    expect(model.supports[0].spring).toEqual([0, 0, 40000, 40000, 40000, 0]);
    expect(model.supports[0].fix).toEqual([true, true, false, false, false, true]);
    const r = analyze(model).cases.P;
    expect(r.disp[2]).toBeCloseTo(-0.01, 12);
    expect(r.disp[3]).toBeCloseTo(120 / 40000, 12);
    expect(r.disp[4]).toBeCloseTo(-90 / 40000, 12);
    const removed = applyOps(base, [{ op: 'foundation', node: 'A', value }, { op: 'foundation', node: 'A', value: null }]).model;
    expect(removed.supports[0].fix).toEqual(fixed);
    expect(removed.supports[0].spring).toBeUndefined();
  });

  it('rejects negative stiffness at the named joint', () => {
    const model = singleBeam();
    model.supports = [{ node: 'A', fix: [...free], spring: [0, 0, -5, 0, 0, 0] }];
    expect(() => analyze(model)).toThrow(ModelError);
    expect(() => analyze(model)).toThrow(/สปริง A/);
  });
});
