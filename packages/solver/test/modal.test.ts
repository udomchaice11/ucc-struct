import { describe, expect, it } from 'vitest';
import { analyze, defaultBuilding, generateBuilding, rectSection, type Model } from '../src';

const mass = 10;
const material = { id: 'M', name: 'Spring surrogate', E: 100_000, G: 40_000, gamma: 0 };
const section = rectSection('SEC', 'Unit area', 1, 1);
const fixed = [true, true, true, true, true, true] as const;
const axial = [false, true, true, true, true, true] as const;
function chain(): Model {
  return {
    version: 1, name: 'Two equal storey stiffnesses and masses', units: 'kN-m',
    nodes: [0, 1, 2].map((x) => ({ id: `N${x}`, x, y: 0, z: 0 })),
    members: [0, 1].map((x) => ({ id: `M${x}`, i: `N${x}`, j: `N${x + 1}`, material: 'M', section: 'SEC' })),
    materials: [material], sections: [section], cases: [],
    supports: [
      { node: 'N0', fix: [...fixed] }, { node: 'N1', fix: [...axial] }, { node: 'N2', fix: [...axial] },
    ], memberLoads: [], nodalLoads: [], combos: [],
  };
}

describe('modal subspace solver', () => {
  it.each(['skyline', 'sparse'] as const)('matches a two-storey shear building and captures total mass with %s', (solver) => {
    const { modal } = analyze(chain(), undefined, { solver, modal: { count: 2, masses: { N1: mass, N2: mass } } });
    const expected = [(3 - Math.sqrt(5)) / 2, (3 + Math.sqrt(5)) / 2].map((factor) => 2 * Math.PI / Math.sqrt(factor * material.E / mass));
    expect(modal?.totalMass).toEqual([20, 0, 0]);
    modal!.modes.forEach((mode, i) => {
      expect(mode.period).toBeCloseTo(expected[i], 10);
      expect(mode.displacement[0]).toBe(0);
      expect(mode.error).toBeLessThan(1e-10);
    });
    expect(modal!.modes.reduce((sum, mode) => sum + mode.massRatio[0], 0)).toBeCloseTo(1, 10);
  });

  it('uses the configured gravity Load Case factors to derive mass', () => {
    const model = chain();
    model.cases = [{ id: 'DL', name: 'Dead', kind: 'dead' }, { id: 'LL', name: 'Live', kind: 'live' }];
    model.nodalLoads = [
      { node: 'N1', case: 'DL', F: [0, 0, -9.80665 * 5, 0, 0, 0] },
      { node: 'N2', case: 'DL', F: [0, 0, -9.80665 * 5, 0, 0, 0] },
      { node: 'N2', case: 'LL', F: [0, 0, -9.80665 * 20, 0, 0, 0] },
    ];
    const fromWeight = analyze(model, undefined, { modal: { count: 2, factors: { DL: 1, LL: 0.25 } } }).modal!;
    const fromMass = analyze(model, undefined, { modal: { count: 2, masses: { N1: 5, N2: 10 } } }).modal!;
    const liveOnly = { ...model, cases: model.cases.slice(1), nodalLoads: model.nodalLoads.filter((load) => load.case === 'LL') };
    const selectedCases = analyze(liveOnly, undefined, { modal: { count: 2, factors: { DL: 1, LL: 0.25 }, loads: model } });
    expect(fromWeight.totalMass[0]).toBeCloseTo(15, 10);
    expect(fromWeight.modes[0].period).toBeCloseTo(fromMass.modes[0].period, 10);
    expect(fromWeight.modes[1].massRatio[0]).toBeCloseTo(fromMass.modes[1].massRatio[0], 10);
    expect(Object.keys(selectedCases.cases)).toEqual(['LL']);
    expect(selectedCases.modal!.modes[0].period).toBeCloseTo(fromMass.modes[0].period, 10);
  });

  it('solves constrained global modes for the example building', () => {
    const model = generateBuilding(defaultBuilding);
    const { modal, stats } = analyze(model, undefined, { solver: 'sparse', modal: { count: 8 } });
    expect(stats.equations).toBeGreaterThan(8);
    expect(modal?.modes).toHaveLength(8);
    expect(modal!.modes[0].period).toBeGreaterThan(modal!.modes[7].period);
    for (const q of [0, 1]) expect(modal!.modes.reduce((sum, mode) => sum + mode.massRatio[q], 0)).toBeLessThanOrEqual(1 + 1e-9);
    expect(modal!.modes[0].massRatio[0] + modal!.modes[0].massRatio[1]).toBeGreaterThan(0.1);
  });
});
