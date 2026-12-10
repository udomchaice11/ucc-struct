import { describe, expect, it } from 'vitest';
import { analyze, applyOps, defaultBuilding, dptAllowableDrift, dptInputForBuilding, dptSeismicReview, dptStabilityCoefficient, generateBuilding } from '../src';

describe('DPT story design checks', () => {
  it('uses Table 2.11-1 and the single-story exception for eligible structures', () => {
    expect([1, 1.25, 1.5].map((I) => dptAllowableDrift(I, 6, 'other'))).toEqual([0.02, 0.015, 0.01]);
    expect([1, 1.25, 1.5].map((I) => dptAllowableDrift(I, 4, 'drift-tolerant'))).toEqual([0.025, 0.02, 0.015]);
    expect(dptAllowableDrift(1.25, 5, 'drift-tolerant')).toBe(0.015);
    expect(dptAllowableDrift(1, 1, 'drift-tolerant')).toBe(Infinity);
    expect(dptAllowableDrift(1, 1, 'masonry-cantilever')).toBe(0.01);
    expect(dptAllowableDrift(1.5, 3, 'masonry-other')).toBe(0.007);
    expect(dptAllowableDrift(1.1, 1, 'other')).toBeNull();
  });

  it('checks 0.1, the β = 1 limit and the cap without applying a second-order factor to an unstable story', () => {
    const low = dptStabilityCoefficient(2000, 0.05, 100, 4, 2.5)!;
    expect(low.theta).toBe(0.1);
    expect(low.status).toBe('within');
    const include = dptStabilityCoefficient(2000, 0.075, 100, 4, 2.5)!;
    expect(include.theta).toBe(0.15);
    expect(include.limit).toBe(0.2);
    expect(include.status).toBe('include-p-delta');
    expect(include.amplification).toBeCloseTo(1 / 0.85, 12);
    expect(dptStabilityCoefficient(2600, 0.075, 100, 4, 2.5)!.status).toBe('include-p-delta');
    expect(dptStabilityCoefficient(3000, 0.075, 100, 4, 2.5)!.status).toBe('exceeds');
    expect(dptStabilityCoefficient(1200, 0.25, 250, 4, 1)?.limit).toBe(0.25);
    expect(dptStabilityCoefficient(1200, 0.25, 0, 4, 1)).toBeNull();
  });

  it('applies EX/EY through the effective mass center and uses paired static shears and drifts', () => {
    const params = { ...defaultBuilding, xSpans: [5], ySpans: [4], storyHeights: [3, 3.8], diaphragm: true,
      seismic: { ...defaultBuilding.seismic, method: 'thai' as const, Ie: 1.25 } };
    const base = generateBuilding(params);
    const roofCorner = base.nodes.find((node) => node.x === 5 && node.y === 4 && node.z === 6.8)!;
    base.nodalLoads.push({ case: 'DL', node: roofCorner.id, F: [0, 0, -90, 0, 0, 0] });
    const { model, warnings } = applyOps(base, [{ op: 'massSource', factors: { DL: 1, SDL: 1, LL: 0.25 } }]);
    expect(warnings).toEqual([]);
    const levels = model.meta!.lateral!.seismic!.levels;
    const roof = levels[1], byId = new Map(model.nodes.map((node) => [node.id, node]));
    expect(roof.center!.x).toBeGreaterThan(2.5);
    expect(roof.center!.y).toBeGreaterThan(2);
    for (const [axis, q] of [['EX', 0], ['EY', 1]] as const) {
      const loads = model.nodalLoads.filter((load) => load.case === axis && byId.get(load.node)?.z === roof.z);
      const torque = loads.reduce((sum, load) => {
        const node = byId.get(load.node)!;
        return sum + load.F[5] + load.F[q] * (q === 0 ? roof.center!.y - node.y : node.x - roof.center!.x);
      }, 0);
      expect(torque).toBeCloseTo(0, 10);
      expect(loads.reduce((sum, load) => sum + load.F[q], 0)).toBeCloseTo(roof.F, 9);
    }
    const analysis = analyze(model, undefined, { modal: { count: 12, accidentalTorsion: true } });
    const input = dptInputForBuilding(params.seismic);
    const check = dptSeismicReview(model, analysis, input, 'other');
    expect(check.stability.messages).toEqual([]);
    expect(check.stability.rows).toHaveLength(4);
    const first = check.stability.rows.find((row) => row.axis === 'X' && row.name === levels[0].story)!;
    expect(first.P).toBeCloseTo(levels[0].W + roof.W, 10);
    expect(first.V).toBeCloseTo(levels[0].F + roof.F, 10);
    expect(first.drift).toBeCloseTo(first.elasticDrift * 4.5 / 1.25, 12);
    expect(first.check.theta).toBeCloseTo(first.P * first.elasticDrift / (first.V * first.height * 1.25), 12);
    expect(check.drift.every((row) => row.drift !== undefined && row.allowed === 0.015 * row.height)).toBe(true);
    const centered = dptSeismicReview(model, { ...analysis, eccentricModal: undefined }, input, 'other');
    expect(centered.drift.some((row) => row.status === 'review')).toBe(true);
    expect(centered.drift.every((row) => row.status !== 'within')).toBe(true);
    const wrongCase = dptSeismicReview(model, { ...analysis, secondOrder: { source: 'case', id: 'EX', iterations: 2, relativeChange: 0 } }, input, 'other');
    expect(wrongCase.stability.rows.every((row) => row.axis === 'Y')).toBe(true);
  });
});
