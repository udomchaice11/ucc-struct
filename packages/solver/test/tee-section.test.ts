import { expect, it } from 'vitest';
import { analyze, applyOps, type Model } from '../src';

it('uses the gross T section and preserves it in the analysis model and edit history', () => {
  const model: Model = {
    version: 1, units: 'kN-m', name: 'Tee cantilever', nodes: [{ id: 'a', x: 0, y: 0, z: 0 }, { id: 'b', x: 3, y: 0, z: 0 }],
    members: [{ id: 'B1', i: 'a', j: 'b', material: 'C', section: 'S', kind: 'beam' }],
    materials: [{ id: 'C', name: 'Concrete', E: 25e6, G: 1e7, gamma: 24 }], sections: [],
    supports: [{ node: 'a', fix: [true, true, true, true, true, true] }],
    cases: [{ id: 'P', name: 'Point test', kind: 'other', selfWeight: 0 }],
    combos: [], memberLoads: [], nodalLoads: [{ node: 'b', case: 'P', F: [0, 0, -10, 0, 0, 0] }],
  };
  const edited = applyOps(model, [
    { op: 'section', members: ['B1'], b: 0.2, h: 0.6, flange: { width: 0.8, thickness: 0.1 } },
  ]);
  expect(edited.warnings).toEqual([]);
  const sec = edited.model.sections[0];
  expect(sec.A).toBeCloseTo(0.18);
  expect(sec.I33).toBeCloseTo(0.00615, 10);
  expect(sec.I22).toBeCloseTo(0.0046, 10);
  expect(analyze(edited.model).cases.P.disp[8]).toBeCloseTo(-10 * 3 ** 3 / (3 * 25e6 * 0.00615), 12);
});
