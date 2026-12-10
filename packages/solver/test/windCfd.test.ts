import { describe, expect, it } from 'vitest';
import { analyze, applyOps, cfdWindCaseId, cfdWindGeometry, cfdWindLoads, cfdWindResultant, defaultBuilding, floorModel, generateBuilding, simulateCfdWind,
  type CfdWindSummary } from '../src';

const params = { ...defaultBuilding, xSpans: [5], ySpans: [4], storyHeights: [3.5, 3.5] };

describe('3D wind CFD', () => {
  it('resolves airflow and transfers the simulated pressure forces to the building and its reactions', () => {
    const base = generateBuilding(params);
    const geometry = cfdWindGeometry(base)!;
    const progress: number[] = [];
    const { summary, field } = simulateCfdWind(geometry, { direction: '−Y', speed: 30, density: 1.225, resolution: 'preview' }, (value) => progress.push(value));
    expect(progress.at(-1)).toBe(1);
    expect(summary.sampled).toBeGreaterThan(20);
    expect(summary.bands).toHaveLength(2);
    expect(field.speed.some((value) => value > 30)).toBe(true);
    expect(field.speed.every(Number.isFinite)).toBe(true);
    expect(summary.bands.every((band) => band.pressures['Y+'] > band.pressures['Y−'])).toBe(true);
    const [fx, fy, fz] = cfdWindResultant(summary);
    expect(fx).toBeCloseTo(0, 6);
    expect(fy).toBeLessThan(0);
    const id = cfdWindCaseId(summary.input.direction);
    const { model } = applyOps(base, [{ op: 'cfdWind', direction: summary.input.direction, value: summary }]);
    expect(model.cases.some((item) => item.id === 'WY')).toBe(true);
    expect(model.combos.some((item) => Object.hasOwn(item.factors, id))).toBe(false);
    const result = analyze(model).cases[id];
    const reactions = Object.values(result.reactions);
    for (const [axis, force] of [fx, fy, fz].entries()) {
      expect(reactions.reduce((sum, item) => sum + item[axis], 0)).toBeCloseTo(-force, 6);
    }
    expect(floorModel(model, 3.5).cases.some((item) => item.id === id)).toBe(false);
    const appliedMoment = model.nodalLoads.filter((load) => load.case === id).reduce((sum, load) =>
      sum + model.nodes.find((node) => node.id === load.node)!.z * load.F[1], 0);
    expect(appliedMoment).toBeCloseTo(summary.levels.reduce((sum, level) => sum + level.z * (level.forces['Y−'] - level.forces['Y+']), 0), 8);
  }, 45_000);

  it('flags stale results and allows deleting or replacing a CFD case', () => {
    const base = generateBuilding(params);
    const geometry = cfdWindGeometry(base)!;
    const summary: CfdWindSummary = {
      geometry, input: { direction: '+X', speed: 30, density: 1.225, resolution: 'preview' },
      mesh: [10, 10, 10], bodyCells: [4, 4, 4], steps: 600, sampled: 50, dragChange: 0,
      bands: [], roofPressure: 0,
      levels: geometry.floors.map((floor) => ({ ...floor, forces: { 'X−': 20, 'X+': -5, 'Y−': 0, 'Y+': 0, Roof: 0 } })),
    };
    const id = cfdWindCaseId(summary.input.direction);
    expect(cfdWindLoads(base, summary)?.length).toBeGreaterThan(0);
    const edit = { op: 'cfdWind', direction: '+X', value: summary } as const;
    const combination = { op: 'loadCombo', value: { id: 'W-EXAMPLE', name: 'Wind example', kind: 'strength', factors: { DL: 1.2, [id]: 1 } } } as const;
    const replaced = applyOps(base, [edit, combination, edit]).model;
    expect(replaced.cases.filter((item) => item.id === id)).toHaveLength(1);
    expect(replaced.nodalLoads.filter((item) => item.case === id)).toEqual(cfdWindLoads(base, summary));
    const changed = generateBuilding({ ...params, xSpans: [7] });
    const stale = applyOps(changed, [edit, combination]).model;
    expect(stale.meta?.cfdWind?.[id].stale).toBe(true);
    expect(stale.nodalLoads.some((item) => item.case === id)).toBe(false);
    expect(() => analyze(stale)).toThrow(/คำนวณ CFD ใหม่/);
    const removed = applyOps(changed, [edit, combination, { ...edit, value: null }]).model;
    expect(removed.cases.some((item) => item.id === id)).toBe(false);
    expect(removed.combos.some((item) => item.id === 'W-EXAMPLE')).toBe(false);
    expect(analyze(removed).cases.DL).toBeDefined();
  });
});
