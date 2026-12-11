import { describe, expect, it } from 'vitest';
import { checkEitBeam, checkPtAcceptance, tisHGeometry } from '../src';

describe('Phase 3 design references', () => {
  it('matches the published EIT 011008-21 worked beam example in NCCE28 STR13 §7.2', () => {
    const ksc = 0.0980665;
    const r = checkEitBeam({ width: 250, depth: 448, fc: 240 * ksc, fy: 5000 * ksc, fyt: 2400 * ksc,
      tensileArea: Math.PI * 12 ** 2, stirrupArea: 2 * Math.PI * 6 ** 2 / 4, spacing: 175, moment: 8314 * 0.00980665, shear: 10413 * 0.00980665 })!;
    expect(Math.abs(r.phiMn / 0.00980665 - 8669)).toBeLessThan(3);
    expect(Math.abs(r.phiVn / 0.00980665 - 10770)).toBeLessThan(3);
    expect(r.rho).toBeGreaterThan(r.rhoMin);
    expect(r.rho).toBeLessThan(r.rhoMax);
    expect(r.ratio).toBeLessThan(1);
  });

  it('takes the governing PT final force before rounding tendons up and checks transfer fibres', () => {
    const base = { width: 1000, thickness: 220, specifiedFinalForce: 280, finalForcePerTendon: 118, tendonCount: 3,
      transferForce: 420, concreteAtTransfer: 25, eccentricity: 55, transferMoment: 23.1 };
    const result = checkPtAcceptance(base)!;
    expect(result.availableFinalForce).toBe(354);
    expect(result.codeMinimumForce).toBe(198);
    expect(result.requiredTendons).toBe(3);
    expect(result.transfer.top).toBeCloseTo(420000 / 220000);
    expect(result.transfer.bottom).toBeCloseTo(result.transfer.top);
    expect(checkPtAcceptance({ ...base, tendonCount: 2 })!.ratioForce).toBeGreaterThan(1);
    expect(checkPtAcceptance({ ...base, transferMoment: 60 })!.ratioTension).toBeGreaterThan(1);
    expect(checkPtAcceptance({ ...base, transferForce: 315 })).toBeUndefined();
    expect(checkPtAcceptance({ ...base, specifiedFinalForce: 150 })!.requiredFinalForce).toBe(198);
  });

  it('applies the verified SYS TIS H section properties with the correct area and inertia conversions', () => {
    const s = tisHGeometry('200x200-49.9')!;
    expect(s.area).toBe(6353);
    expect(s.ix).toBe(4720 * 1e4);
    expect(s.iy).toBe(1600 * 1e4);
    expect(s.clearWeb).toBe(150);
    expect(s.zx).toBe(472e3);
    expect(s.zy).toBe(160e3);
    expect(tisHGeometry('200x200-unknown')).toBeUndefined();
  });
});
