/** ACI 318-19 §§8.4.4, 22.6. Rectangular support, normalweight concrete, mm/MPa/kN/kN·m. */
export interface PunchingDemand {
  /** Shear through the section, after deducting loads inside its perimeter. */
  shear: number;
  /** Signed moments about X and Y through the support centre, using the same force convention. */
  mx: number;
  my: number;
}
export interface PunchingInput {
  width: number;
  length: number;
  depth: number;
  fc: number;
  /** Free edges coincide with the negative X and/or negative Y faces of the support. */
  location: 'interior' | 'edge' | 'corner';
  demand: PunchingDemand;
  /** Concentric rectangular thickening. Use slab depth and section-specific demands at the outer check. */
  drop?: { width: number; length: number; slabDepth: number; demand: PunchingDemand };
}

interface Point { x: number; y: number }
interface Leg { from: Point; to: Point; length: number }
const leg = (from: Point, to: Point): Leg => ({ from, to, length: Math.hypot(to.x - from.x, to.y - from.y) });

function section(width: number, length: number, d: number, fc: number, location: PunchingInput['location'], demand: PunchingDemand) {
  const xmin = -(width + (location === 'interior' ? d : 0)) / 2;
  const ymin = -(length + (location === 'corner' ? 0 : d)) / 2;
  const xmax = (width + d) / 2;
  const ymax = (length + d) / 2;
  const a = { x: xmin, y: ymin }, b = { x: xmax, y: ymin }, c = { x: xmax, y: ymax }, e = { x: xmin, y: ymax };
  const legs = [leg(b, c), leg(c, e)];
  if (location !== 'corner') legs.push(leg(a, b));
  if (location === 'interior') legs.push(leg(e, a));

  const b0 = legs.reduce((sum, l) => sum + l.length, 0);
  const center = {
    x: legs.reduce((sum, l) => sum + l.length * (l.from.x + l.to.x) / 2, 0) / b0,
    y: legs.reduce((sum, l) => sum + l.length * (l.from.y + l.to.y) / 2, 0) / b0,
  };
  let ix = 0, iy = 0, ixy = 0;
  for (const { from, to, length: s } of legs) {
    const x = (from.x + to.x) / 2 - center.x;
    const y = (from.y + to.y) / 2 - center.y;
    const spanX = to.x - from.x;
    const spanY = to.y - from.y;
    ix += s * d * (y * y + spanY * spanY / 12 + (spanY !== 0 ? d * d / 12 : 0));
    iy += s * d * (x * x + spanX * spanX / 12 + (spanX !== 0 ? d * d / 12 : 0));
    ixy += s * d * x * y;
  }
  // The basic gamma factors apply together with the slab's flexural transfer reinforcement.
  const widthCritical = xmax - xmin;
  const lengthCritical = ymax - ymin;
  const gammaVx = 1 - 1 / (1 + (2 / 3) * Math.sqrt(lengthCritical / widthCritical));
  const gammaVy = 1 - 1 / (1 + (2 / 3) * Math.sqrt(widthCritical / lengthCritical));
  const shearN = demand.shear * 1e3;
  const mxAtCentroid = demand.mx - demand.shear * center.y / 1e3;
  const myAtCentroid = demand.my + demand.shear * center.x / 1e3;
  const qx = gammaVx * mxAtCentroid * 1e6;
  const qy = -gammaVy * myAtCentroid * 1e6;
  const determinant = ix * iy - ixy * ixy;
  const gradientY = (qx * iy - qy * ixy) / determinant;
  const gradientX = (qy * ix - qx * ixy) / determinant;
  const direct = shearN / (b0 * d);
  const stressAtCorners = [...new Set(legs.flatMap((l) => [l.from, l.to]))].map((p) => ({
    ...p, stress: direct + gradientY * (p.y - center.y) + gradientX * (p.x - center.x),
  }));
  const stress = Math.max(...stressAtCorners.map((p) => Math.abs(p.stress)));
  const sizeFactor = Math.min(1, Math.sqrt(2 / (1 + 0.004 * d)));
  const beta = Math.max(width, length) / Math.min(width, length);
  const alpha = location === 'interior' ? 40 : location === 'edge' ? 30 : 20;
  const candidates = [0.33, 0.17 + 0.33 / beta, 0.17 + 0.083 * alpha * d / b0].map((v) => v * sizeFactor * Math.sqrt(fc));
  const phiVc = 0.75 * Math.min(...candidates);
  return { b0, center, depth: d, ix, iy, ixy, gammaVx, gammaVy, mxAtCentroid, myAtCentroid, direct, stressAtCorners, stress, sizeFactor, beta, alpha, phiVc, ratio: stress / phiVc };
}

export function checkPunching(input: PunchingInput) {
  const { width, length, depth, fc, location, demand, drop } = input;
  const validDemand = (x: PunchingDemand) => [x.shear, x.mx, x.my].every(Number.isFinite);
  if (![width, length, depth, fc].every((v) => Number.isFinite(v) && v > 0) || fc > 70 || !validDemand(demand)) return undefined;
  // Truncated or offset drops require additional perimeter geometry.
  if (drop && (location !== 'interior' || ![drop.width, drop.length, drop.slabDepth].every(Number.isFinite)
    || drop.width <= width + depth || drop.length <= length + depth || drop.slabDepth <= 0
    || drop.slabDepth >= depth || !validDemand(drop.demand))) return undefined;
  const column = section(width, length, depth, fc, location, demand);
  const outer = drop ? section(drop.width, drop.length, drop.slabDepth, fc, location, drop.demand) : undefined;
  return { column, outer, ratio: Math.max(column.ratio, outer?.ratio ?? 0) };
}

export interface PtServiceInput {
  /** Gross strip width and thickness, mm. */
  width: number;
  thickness: number;
  fc: number;
  /** Effective force after losses, kN, and eccentricity positive below the centroid, mm. */
  effectiveForce: number;
  eccentricity: number;
  /** Service moments positive for sagging, including secondary PT moments, kN·m. */
  sustainedMoment: number;
  totalMoment: number;
}

/** ACI 318-19 §§8.3.4, 24.5.2. Normalweight, Class U two-way rectangular service strip. */
export function checkPtService(i: PtServiceInput) {
  const { width: b, thickness: h, fc, effectiveForce: pe, eccentricity: e, sustainedMoment, totalMoment } = i;
  if (!Object.values(i).every(Number.isFinite) || Math.min(b, h, fc, pe) <= 0 || fc > 70 || Math.abs(e) >= h / 2) return undefined;
  const area = b * h;
  const modulus = b * h * h / 6;
  const averageCompression = pe * 1e3 / area;
  const limits = { sustainedCompression: 0.45 * fc, totalCompression: 0.60 * fc, tension: 0.50 * Math.sqrt(fc) };
  const stresses = (m: number) => {
    const bending = (m * 1e6 - pe * 1e3 * e) / modulus;
    return { top: averageCompression + bending, bottom: averageCompression - bending };
  };
  const sustained = stresses(sustainedMoment);
  const total = stresses(totalMoment);
  const tension = Math.max(0, -Math.min(sustained.top, sustained.bottom, total.top, total.bottom));
  const tensionRatio = tension / limits.tension;
  const ratio = Math.max(Math.max(sustained.top, sustained.bottom) / limits.sustainedCompression,
    Math.max(total.top, total.bottom) / limits.totalCompression, tensionRatio);
  return { area, modulus, averageCompression, sustained, total, limits, tension, tensionRatio, ratio };
}
