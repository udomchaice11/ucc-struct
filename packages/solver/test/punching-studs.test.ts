import { describe, expect, it } from 'vitest';
import { designPunchingStuds, type PunchingStudInput } from '../src';

const input: PunchingStudInput = {
  width: 400, length: 400, depth: 200, thickness: 250, fc: 28, demand: { shear: 650, mx: 0, my: 0 },
  clearX: 1500, clearY: 1500, diameter: 12, headDiameter: 42, assemblyHeight: 205, topCover: 20, bottomCover: 20, barDiameter: 16, fy: 420,
};

describe('ACI 318-19 headed shear studs', () => {
  it('sizes a symmetric layout and checks the three failure modes against independent equations', () => {
    const r = designPunchingStuds(input)!;
    expect(r.status).toBe('checked');
    if (r.status !== 'checked') throw new Error(`Unexpected layout state ${r.status}`);
    const { depth: d, width, length, fc, fy, diameter, demand } = input;
    expect(r.base.stress).toBeCloseTo(demand.shear * 1000 / (2 * (width + length + 2 * d) * d), 10);
    expect(r.maxStress).toBeCloseTo(0.75 * 0.66 * Math.sqrt(fc), 10);
    expect(r.phiVcOutside).toBeCloseTo(0.75 * 0.17 * Math.sqrt(fc), 10);
    expect(r.outside.stress).toBeCloseTo(demand.shear * 1000 / (r.outside.b0 * d), 10);
    expect(r.cost).toBe(2 * (r.nx + r.ny) * r.rows);
    expect(r.av).toBeCloseTo(2 * (r.nx + r.ny) * Math.PI * diameter ** 2 / 4, 10);
    expect(r.avMin).toBeGreaterThanOrEqual(0.17 * Math.sqrt(fc) * r.base.b0 * r.pitch / fy);
    expect(r.first).toBeLessThanOrEqual(d / 2);
    expect(r.pitch).toBeLessThanOrEqual(d / 2);
    expect(r.outsideRatio).toBeLessThanOrEqual(1);
    expect(r.insideRatio).toBeLessThanOrEqual(1);
  });

  it('includes concurrent biaxial moments and rejects crushing, deficient anchorage and a nearby edge', () => {
    const biaxial = designPunchingStuds({ ...input, demand: { shear: 650, mx: 20, my: 15 } })!;
    expect(biaxial.status).toBe('checked');
    expect(biaxial.base.stress).toBeGreaterThan(biaxial.base.direct);
    if (biaxial.status === 'checked') expect(biaxial.outside.stress).toBeGreaterThan(650000 / (biaxial.outside.b0 * input.depth));
    expect(designPunchingStuds({ ...input, demand: { shear: 1400, mx: 0, my: 0 } })?.status).toBe('crushing');
    expect(designPunchingStuds({ ...input, assemblyHeight: 190 })?.status).toBe('assembly');
    expect(designPunchingStuds({ ...input, headDiameter: 30 })?.status).toBe('assembly');
    expect(designPunchingStuds({ ...input, clearX: 650 })?.status).toBe('clearance');
  });
});
