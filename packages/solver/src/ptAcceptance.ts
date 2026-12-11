/** Force-based tendon schedule, PTI Technical Note 17. Inputs use kN, mm and MPa. */
export interface PtAcceptanceInput {
  width: number;
  thickness: number;
  specifiedFinalForce: number;
  /** Supplier's minimum final effective force per installed tendon, after all losses. */
  finalForcePerTendon: number;
  tendonCount: number;
  /** At the section being checked, after immediate losses. */
  transferForce: number;
  concreteAtTransfer: number;
  eccentricity: number;
  transferMoment: number;
}

export function checkPtAcceptance(i: PtAcceptanceInput) {
  const { width, thickness, specifiedFinalForce, finalForcePerTendon, tendonCount, transferForce, concreteAtTransfer, eccentricity, transferMoment } = i;
  if (!Object.values(i).every(Number.isFinite) || Math.min(width, thickness, specifiedFinalForce, finalForcePerTendon, transferForce, concreteAtTransfer) <= 0
    || !Number.isSafeInteger(tendonCount) || tendonCount <= 0 || Math.abs(eccentricity) >= thickness / 2 || concreteAtTransfer > 70) return undefined;
  const area = width * thickness;
  const modulus = width * thickness ** 2 / 6;
  // ACI 318M uses 0.9 MPa for the two-way slab minimum average effective compressive stress.
  const minimumCompression = 0.9;
  const codeMinimumForce = minimumCompression * area / 1000;
  const requiredFinalForce = Math.max(specifiedFinalForce, codeMinimumForce);
  const availableFinalForce = tendonCount * finalForcePerTendon;
  if (transferForce < availableFinalForce) return undefined;
  const ratioForce = requiredFinalForce / availableFinalForce;
  const requiredTendons = Math.ceil(requiredFinalForce / finalForcePerTendon - 1e-10);
  const transferCompression = transferForce * 1000 / area;
  const transferBending = (transferMoment * 1e6 - transferForce * 1000 * eccentricity) / modulus;
  const transfer = { top: transferCompression + transferBending, bottom: transferCompression - transferBending };
  // General transfer section away from simple-support ends. Higher tensile stresses require a bonded reinforcement check.
  const compressionLimit = 0.60 * concreteAtTransfer;
  const tensionLimit = 0.25 * Math.sqrt(concreteAtTransfer);
  const compression = Math.max(transfer.top, transfer.bottom);
  const tension = Math.max(0, -Math.min(transfer.top, transfer.bottom));
  const ratioCompression = compression / compressionLimit;
  const ratioTension = tension / tensionLimit;
  return { area, modulus, availableFinalForce, requiredFinalForce, codeMinimumForce, requiredTendons,
    averageFinalCompression: availableFinalForce * 1000 / area, minimumCompression, transfer, compression, tension, compressionLimit, tensionLimit,
    ratioForce, ratioCompression, ratioTension, ratio: Math.max(ratioForce, ratioCompression, ratioTension) };
}
