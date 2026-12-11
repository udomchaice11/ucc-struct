import { describe, expect, it } from 'vitest';
import { analyze, checkBeamSeismic, checkColumnHoops, checkColumnJoint, checkColumnSeismicShear, checkPtService, checkPunching, checkSteelI, modelPunching, rectSection, type Model, type SteelIInput } from '../src';

const inch = 25.4, kip = 4.448221615, kipFt = kip * 0.3048, psi = 0.00689475729;
const concrete = { width: 16 * inch, length: 16 * inch, depth: 5.75 * inch, fc: 4000 * psi };

describe('ACI 318 rectangular punching checks', () => {
  it('reproduces the StructurePoint interior gamma-v benchmark', () => {
    const r = checkPunching({ ...concrete, location: 'interior', demand: { shear: 75.91 * kip, mx: 11.52 * kipFt, my: 0 } })!.column;
    expect(r.b0 / inch).toBeCloseTo(87, 8);
    expect(r.gammaVx).toBeCloseTo(0.4, 9);
    expect(r.ix / inch ** 4).toBeCloseTo(40131, 0);
    expect(r.stress / psi).toBeCloseTo(166.7, 0);
  });

  it('recovers the eccentric edge centroid and yields the stated reference shear stress at the closed leg', () => {
    const r = checkPunching({ ...concrete, location: 'edge', demand: { shear: 36.03 * kip, mx: 0, my: -69.32 * kipFt } })!.column;
    expect(r.b0 / inch).toBeCloseTo(59.5, 8);
    expect(10.875 - r.center.x / inch).toBeCloseTo(5.99, 2);
    expect(r.gammaVy).toBeCloseTo(0.383, 3);
    expect(r.iy / inch ** 4).toBeCloseTo(14110, -1);
    const front = r.stressAtCorners.find((point) => point.x === (concrete.width + concrete.depth) / 2);
    expect(front!.stress / psi).toBeCloseTo(211.9, 0);
    expect(r.stress).toBeGreaterThanOrEqual(Math.abs(front!.stress));
  });

  it('checks the outer drop separately and develops coupled stress at a corner', () => {
    const r = checkPunching({ ...concrete, location: 'interior', demand: { shear: 200, mx: 0, my: 0 },
      drop: { width: 1600, length: 1600, slabDepth: 100, demand: { shear: 550, mx: 10, my: 0 } } })!;
    expect(r.outer!.b0).toBe(6800);
    expect(r.ratio).toBe(r.outer!.ratio);
    const c = checkPunching({ ...concrete, location: 'corner', demand: { shear: 100, mx: 20, my: -30 } })!.column;
    expect(c.ixy).not.toBe(0);
    expect(c.stress).toBeGreaterThan(c.direct);
    const opposite = checkPunching({ ...concrete, location: 'corner', demand: { shear: -100, mx: -20, my: 30 } })!.column;
    expect(c.stress).toBeCloseTo(opposite.stress, 10);
    expect(checkPunching({ ...concrete, location: 'corner', demand: { shear: 0, mx: 0, my: 0 },
      drop: { width: 1600, length: 1600, slabDepth: 100, demand: { shear: 0, mx: 0, my: 0 } } })).toBeUndefined();
  });

  it('uses equilibrium, live run combinations and load inside the perimeter on a shell-column model', () => {
    const id = (x: number, y: number) => `n${x}_${y}`;
    const model: Model = {
      name: 'Flat plate and column', version: 1, units: 'kN-m', analysis: { dim: '3D' },
      materials: [{ id: 'C', name: 'C28', E: 25e6, G: 10416666.667, gamma: 24, fc: 28 }],
      nodes: [{ id: 'base', x: 0, y: 0, z: -3 }], supports: [{ node: 'base', fix: [true, true, true, true, true, true] }],
      sections: [rectSection('C1', 'C1', 0.4, 0.56)], members: [{ id: 'C1', i: 'base', j: id(0, 0), kind: 'column', section: 'C1', material: 'C' }],
      cases: [{ id: 'L', name: 'L', kind: 'live' }], combos: [1, 1.6].map((f, k) => ({ id: `U${k + 1}`, name: `UL ${f}`, factors: { L: f }, kind: 'strength' })),
      nodalLoads: [], memberLoads: [], shells: [], shellLoads: [],
    };
    for (const x of [-2, 0, 2]) for (const y of [-2, 0, 2]) {
      model.nodes.push({ id: id(x, y), x, y, z: 0 });
      if (x === 2 || y === 2) continue;
      const key = `s${x}_${y}`;
      model.shells!.push({ id: key, panel: 'S1', nodes: [id(x, y), id(x + 2, y), id(x + 2, y + 2), id(x, y + 2)], material: 'C', thickness: 0.25, selfWeight: false });
      model.shellLoads!.push({ shell: key, case: 'L', pressure: -5, dir: 'GZ' });
    }
    const a = analyze(model);
    const r = modelPunching(model, a, 'C1', 200)!;
    expect(r.combo).toBe('U2');
    expect(r.fromColumns.shear).toBeCloseTo(128, 7);
    expect(r.input.demand.shear).toBeCloseTo(128 - 8 * 0.76 * 0.60, 7);
    expect(r.input.demand.mx).toBeCloseTo(0, 7);
    expect(r.input.demand.my).toBeCloseTo(0, 7);
    expect(modelPunching(model, a, 'C1', 260)).toBeUndefined();
    expect(modelPunching({ ...model, combos: [...model.combos, { id: 'unrun', name: 'unrun', kind: 'strength', factors: { L: 3 } }] }, a, 'C1', 200)).toBeUndefined();
  });
});

describe('PT service, AISC and DPT section checks', () => {
  it('uses effective PT and sustained/total moments with the correct fibre signs', () => {
    const r = checkPtService({ width: 1000, thickness: 200, fc: 30, effectiveForce: 200, eccentricity: 50, sustainedMoment: 10, totalMoment: 20 })!;
    expect(r.averageCompression).toBe(1);
    expect(r.sustained).toEqual({ top: 1, bottom: 1 });
    expect(r.total.top).toBeCloseTo(2.5, 10);
    expect(r.total.bottom).toBeCloseTo(-0.5, 10);
    expect(r.tensionRatio).toBeCloseTo(0.5 / (0.5 * Math.sqrt(30)), 10);
  });

  it('reduces steel capacities by method and accounts for lateral-torsional buckling', () => {
    const steel: SteelIInput = { method: 'LRFD', depth: 303, flange: 165, tf: 13.1, tw: 8, clearWeb: 256, area: 6910, ix: 1.125e8, iy: 9.86e6,
      zx: 831000, zy: 186000, j: 338000, cw: 2.07e11, fy: 345, fu: 450, kxL: 3000, kyL: 3000, kzL: 3000, lb: 0, cb: 1,
      axial: 380, mx: 110, my: 7, shear: 65 };
    const r = checkSteelI(steel)!;
    const a = checkSteelI({ ...steel, method: 'ASD' })!;
    const long = checkSteelI({ ...steel, lb: 12000 })!;
    if (r.scope !== 'checked' || a.scope !== 'checked' || long.scope !== 'checked') throw new Error('Test shape must be supported');
    expect(r.mcx).toBeCloseTo(0.9 * 345 * 831000 / 1e6, 8);
    expect(r.vc).toBeCloseTo(0.6 * 345 * 303 * 8 / 1e3, 8);
    expect(a.mcx).toBeCloseTo(r.mnx / 1.67, 8);
    expect(a.pc).toBeLessThan(r.pc);
    expect(long.mcx).toBeLessThan(r.mcx);
    expect(checkSteelI({ ...steel, tf: 5 })!.scope).toBe('local-buckling');
  });

  it('uses the SMF column strength without concrete when both axial and seismic shear conditions apply', () => {
    const input = { clearHeight: 3, topPositive: 230, topNegative: 240, bottomPositive: 245, bottomNegative: 220,
      analysisShear: 120, axialCompression: 250, area: 220000, fc: 28, phiVn: 270, phiVs: 180 };
    const r = checkColumnSeismicShear(input)!;
    expect(r.seismicShear).toBeCloseTo(485 / 3);
    expect(r.axialLimit).toBe(308);
    expect(r.omitConcrete).toBe(true);
    expect(r.ratio).toBeCloseTo((485 / 3) / 180);
    expect(checkColumnSeismicShear({ ...input, axialCompression: 308 })?.designStrength).toBe(270);
    expect(checkColumnSeismicShear({ ...input, analysisShear: 340 })?.designStrength).toBe(270);
    expect(checkColumnSeismicShear({ ...input, phiVs: 0 })?.ratio).toBe(Infinity);
  });

  it('checks two opposite capacity shear cases, both ductility classes and the adverse joint direction', () => {
    expect(checkColumnJoint({ columnAbove: 250, columnBelow: 230, beamPositive: 400, beamNegative: 450 })!.ratio).toBeCloseTo(540 / 480);
    const beam = { clearSpan: 5, depth: 600, effectiveDepth: 500, bar: 20, hoop: 9, hoopSpacing: 100, firstHoop: 45,
      midSpacing: 240, hoopLength: 1200, gravityLeft: 55, gravityRight: -45, leftPositive: 100, leftNegative: 200,
      rightPositive: 150, rightNegative: 110, analysisShear: 90, doubledSeismicShear: 110, designResistance: 150 };
    const special = checkBeamSeismic({ ...beam, system: 'smf' })!;
    expect(special.governingShear).toBe(125);
    expect(special.endLimit).toBe(125);
    expect(checkBeamSeismic({ ...beam, system: 'imf' })!.governingShear).toBe(110);
    const hoops = checkColumnHoops({ system: 'smf', clearHeight: 3600, width: 380, depth: 450, bar: 20, hoop: 10,
      crossSpacing: 300, endSpacing: 105, firstHoop: 45, midSpacing: 120, confinedLength: 600 })!;
    expect(hoops.limit).toBe(95);
    expect(hoops.lengthRequired).toBe(600);
    expect(hoops.ratio).toBeCloseTo(105 / 95);
  });
});
