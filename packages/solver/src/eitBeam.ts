/**
 * EIT 011008-21, singly reinforced rectangular beam strength checks as documented
 * in NCCE28 paper STR13 §§4, 7. Inputs in mm, MPa, kN and kN·m.
 */
export interface EitBeamInput {
  width: number;
  depth: number;
  fc: number;
  fy: number;
  fyt: number;
  tensileArea: number;
  stirrupArea: number;
  spacing: number;
  moment: number;
  shear: number;
}

export function checkEitBeam(i: EitBeamInput) {
  const { width: b, depth: d, fc, fy, fyt, tensileArea: As, stirrupArea: Av, spacing: s, moment: Mu, shear: Vu } = i;
  if (!Object.values(i).every(Number.isFinite) || Math.min(b, d, fc, fy, fyt, As, Av, s) <= 0 || fc > 70 || fy > 500 || fyt > 500) return undefined;
  const kscToMPa = 0.0980665;
  const fcKsc = fc / kscToMPa, fyKsc = fy / kscToMPa;
  const beta = Math.max(0.65, 0.85 - 0.05 * Math.max(0, fcKsc - 280) / 70);
  const rho = As / (b * d);
  const rhoMin = 14 / fyKsc;
  const rhoBalanced = beta * 0.85 * fcKsc * 6120 / (fyKsc * (6120 + fyKsc));
  const rhoMax = 0.75 * rhoBalanced;
  const a = As * fy / (0.85 * fc * b);
  const phiMn = 0.90 * As * fy * (d - a / 2) / 1e6;
  const vc = 0.53 * Math.sqrt(fcKsc) * kscToMPa * b * d / 1000;
  const vs = Av * fyt * d / s / 1000;
  const phiVn = 0.85 * (vc + vs);
  const sLimit = d / 2;
  const momentRatio = phiMn > 0 ? Math.abs(Mu) / phiMn : Infinity;
  const shearRatio = Math.abs(Vu) / phiVn;
  const steelRatio = Math.max(rhoMin / rho, rho / rhoMax);
  return { beta, rho, rhoMin, rhoMax, a, phiMn, vc, vs, phiVn, sLimit, momentRatio, shearRatio, steelRatio,
    ratio: Math.max(momentRatio, shearRatio, steelRatio, s / sLimit) };
}
