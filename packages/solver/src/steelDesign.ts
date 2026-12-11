/** AISC 360-22. Doubly symmetric compact rolled I, no holes/web stiffeners, mm/MPa/kN/kN·m. */
export interface SteelIInput {
  method: 'LRFD' | 'ASD';
  depth: number;
  flange: number;
  tf: number;
  tw: number;
  /** Clear flat web between fillets, from the section catalogue. */
  clearWeb: number;
  area: number;
  ix: number;
  iy: number;
  zx: number;
  zy: number;
  j: number;
  cw: number;
  fy: number;
  fu: number;
  kxL: number;
  kyL: number;
  kzL: number;
  lb: number;
  cb: number;
  /** Positive for compression, negative for tension. */
  axial: number;
  mx: number;
  my: number;
  shear: number;
}

export function checkSteelI(i: SteelIInput) {
  const { depth: h, flange: bf, tf, tw, clearWeb, area: a, ix, iy, zx, zy, j, cw, fy, fu, kxL, kyL, kzL, lb, cb } = i;
  if (![h, bf, tf, tw, clearWeb, a, ix, iy, zx, zy, j, cw, fy, fu, kxL, kyL, kzL, lb, cb, i.axial, i.mx, i.my, i.shear].every(Number.isFinite)
    || Math.min(h, bf, tf, tw, clearWeb, a, ix, iy, zx, zy, j, cw, fy, kxL, kyL, kzL) <= 0
    || tw >= bf || clearWeb > h - 2 * tf || ix < iy || lb < 0 || fu < fy || cb < 1 || cb > 3) return undefined;
  const E = 200000, G = 77200;
  const slenderFlange = bf / (2 * tf), slenderWeb = clearWeb / tw;
  const flangeLimit = 0.38 * Math.sqrt(E / fy), webLimit = 3.76 * Math.sqrt(E / fy);
  const webAxialLimit = 1.49 * Math.sqrt(E / fy);
  if (slenderFlange > flangeLimit || slenderWeb > webLimit || (i.axial > 0 && slenderWeb > webAxialLimit)) {
    return { scope: 'local-buckling' as const, slenderFlange, slenderWeb, flangeLimit, webLimit, webAxialLimit };
  }
  const rx = Math.sqrt(ix / a), ry = Math.sqrt(iy / a);
  const sx = 2 * ix / h, sy = 2 * iy / bf;
  const fe = Math.min(Math.PI ** 2 * E / (kxL / rx) ** 2, Math.PI ** 2 * E / (kyL / ry) ** 2,
    (Math.PI ** 2 * E * cw / kzL ** 2 + G * j) / (ix + iy));
  const fcr = fy / fe <= 2.25 ? (0.658 ** (fy / fe)) * fy : 0.877 * fe;
  const lrfd = i.method === 'LRFD';
  const pnYield = fy * a / 1e3, pnRupture = fu * a / 1e3, pnBuckling = fcr * a / 1e3;
  const pc = i.axial >= 0 ? pnBuckling * (lrfd ? 0.9 : 1 / 1.67)
    : Math.min(pnYield * (lrfd ? 0.9 : 1 / 1.67), pnRupture * (lrfd ? 0.75 : 1 / 2.00));

  const h0 = h - tf;
  const rts = Math.sqrt(Math.sqrt(iy * cw) / sx);
  const lp = 1.76 * ry * Math.sqrt(E / fy);
  const jRatio = j / (sx * h0);
  const lr = 1.95 * rts * E / (0.7 * fy) * Math.sqrt(jRatio + Math.sqrt(jRatio ** 2 + 6.76 * (0.7 * fy / E) ** 2));
  const mpx = fy * zx;
  const ltb = lb <= lp ? mpx : lb <= lr
    ? cb * (mpx - (mpx - 0.7 * fy * sx) * (lb - lp) / (lr - lp))
    : cb * Math.PI ** 2 * E / (lb / rts) ** 2 * Math.sqrt(1 + 0.078 * jRatio * (lb / rts) ** 2) * sx;
  const mnx = Math.min(mpx, ltb) / 1e6;
  const mny = Math.min(fy * zy, 1.6 * fy * sy) / 1e6;
  const mcx = mnx * (lrfd ? 0.9 : 1 / 1.67);
  const mcy = mny * (lrfd ? 0.9 : 1 / 1.67);
  const stockyWeb = slenderWeb <= 2.24 * Math.sqrt(E / fy);
  const cv = stockyWeb ? 1 : Math.min(1, 1.10 * Math.sqrt(5.34 * E / fy) / slenderWeb);
  const vn = 0.60 * fy * h * tw * cv / 1e3;
  const vc = vn * (lrfd ? stockyWeb ? 1 : 0.9 : stockyWeb ? 1 / 1.50 : 1 / 1.67);

  const axialRatio = Math.abs(i.axial) / pc;
  const bendingRatio = Math.abs(i.mx) / mcx + Math.abs(i.my) / mcy;
  // Using the unreduced bending demands for tension as well gives the conservative H1.1 interaction.
  const interaction = axialRatio < 0.2 ? axialRatio / 2 + bendingRatio : axialRatio + (8 / 9) * bendingRatio;
  const shearRatio = Math.abs(i.shear) / vc;
  return { scope: 'checked' as const, slenderFlange, slenderWeb, flangeLimit, webLimit, webAxialLimit, rx, ry, fe, fcr, lp, lr,
    pc, mcx, mcy, vc, pnYield, pnRupture, pnBuckling, mnx, mny, vn, cv, axialRatio, bendingRatio, interaction, shearRatio,
    ratio: Math.max(interaction, shearRatio) };
}
