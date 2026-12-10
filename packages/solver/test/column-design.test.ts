import { describe, expect, it } from 'vitest';
import { analyze, defaultBuilding, designColumn, designColumnSection, generateBuilding, memberStations, nonswayColumnMagnification } from '../src';

describe('rectangular column design demand provenance', () => {
  it('reports simultaneous axial and biaxial demand instead of the independent envelope maxima', () => {
    const axial = { Pu: 1650, M3: 2, M2: 3, name: 'Axial peak', source: { combo: 'GRAV', member: 'C2', station: 0, order: 1 as const } };
    const moments = { Pu: 200, M3: 160, M2: 100, name: 'Moment demand', source: { combo: 'EQ', member: 'C3', station: 3.2, order: 2 as const } };
    const result = designColumnSection({ id: 'Group', b: 500, h: 600, fc: 30, fy: 390, fys: 235, Vu: 40, demands: [axial, moments] });
    expect(result.Pu).toBe(axial.Pu);
    expect(result.critical).toMatchObject(moments);
    const demand = result.critical!;
    expect(result.ratio).toBeCloseTo(moments.M3 / demand.phiM3 + moments.M2 / demand.phiM2, 12);
  });

  it('tags and traces the selected second-order combination back to the governing station', () => {
    const base = generateBuilding({ ...defaultBuilding, xSpans: [5], ySpans: [4], storyHeights: [3.8] });
    const model = { ...base, combos: base.combos.filter((combo) => combo.id === 'U2') };
    const result = analyze(model, undefined, { secondOrder: { source: 'combo', id: 'U2' } });
    const member = model.members.find((item) => item.kind === 'column')!;
    const design = designColumn(model, result, member.id);
    expect(design.critical?.source).toMatchObject({ combo: 'U2', member: member.id, order: 2 });
    const actual = memberStations(model, result.combos.U2, member.id, 5, false);
    const k = actual.s.indexOf(design.critical!.source!.station);
    expect(k).toBeGreaterThanOrEqual(0);
    expect(design.critical!.Pu).toBeCloseTo(-actual.N[k], 10);
    expect(design.critical!.M2).toBeCloseTo(Math.abs(actual.M2[k]), 10);
    expect(design.critical!.M3).toBeCloseTo(Math.abs(actual.M3[k]), 10);
  });
});

describe('ACI 318-19 braced-column magnification', () => {
  const base = { b: 400, h: 600, Ec: 30_000, Pu: 2000, Mu2: 20, Mu3: 80,
    length2: 4, length3: 3, k2: 1, k3: 1, sustained: 0.4 };

  it('uses the correct local inertia, unsupported length and minimum moment in each direction', () => {
    const result = nonswayColumnMagnification(base)!;
    const expectedEI2 = 0.4 * 30_000 * (600 * 400 ** 3 / 12) / 1.4;
    const expectedPc2 = Math.PI ** 2 * expectedEI2 / 4_000 ** 2 / 1000;
    const expectedFactor = 1 / (1 - 2000 / (0.75 * expectedPc2));
    expect(result.axis2.EI).toBeCloseTo(expectedEI2, 4);
    expect(result.axis2.Pc).toBeCloseTo(expectedPc2, 9);
    expect(result.axis2.status).toBe('magnified');
    expect(result.axis2.minimum).toBe(54);
    expect(result.axis2.moment).toBeCloseTo(54 * expectedFactor, 11);
    expect(result.axis3.status).toBe('waived');
    expect(result.axis3.moment).toBe(80);
  });

  it('flags an excessive increase and a nonpositive denominator, and skips tensile magnification', () => {
    const { axis2 } = nonswayColumnMagnification(base)!;
    expect(nonswayColumnMagnification({ ...base, Pu: 0.4 * axis2.Pc })?.axis2.status).toBe('above-limit');
    expect(nonswayColumnMagnification({ ...base, Pu: 0.8 * axis2.Pc })?.axis2).toMatchObject({ status: 'unstable' });
    expect(nonswayColumnMagnification({ ...base, Pu: -80 })?.axis2.moment).toBe(base.Mu2);
    expect(nonswayColumnMagnification({ ...base, sustained: -0.1 })).toBeNull();
  });
});
