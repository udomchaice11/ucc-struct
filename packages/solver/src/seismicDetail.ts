/** DPT 1301/1302-61 revised edition, chapter 5. Input strengths at the joint faces in kN·m. */
export interface BeamSeismicInput {
  system: 'imf' | 'smf';
  clearSpan: number;
  depth: number;
  effectiveDepth: number;
  bar: number;
  hoop: number;
  hoopSpacing: number;
  firstHoop: number;
  midSpacing: number;
  /** Distance from each joint face covered by the specified end spacing, mm. */
  hoopLength: number;
  /** Gravity-only shears at the two faces, with all load factors applied, kN. */
  gravityLeft: number;
  gravityRight: number;
  /** DPT IMF §5.2.7 uses nominal N, and SMF §5.2.8 uses probable pr. */
  leftPositive: number;
  leftNegative: number;
  rightPositive: number;
  rightNegative: number;
  analysisShear: number;
  /** IMF only. Maximum design shear with twice the code seismic load. */
  doubledSeismicShear: number;
  /** Design shear resistance in the end zone, with the applicable concrete contribution, kN. */
  designResistance: number;
}
export function checkBeamSeismic(i: BeamSeismicInput) {
  const { system, clearSpan, depth, effectiveDepth: d, bar, hoop, hoopSpacing, firstHoop, midSpacing, hoopLength,
    gravityLeft, gravityRight, leftPositive, leftNegative, rightPositive, rightNegative, analysisShear, doubledSeismicShear, designResistance } = i;
  if (![clearSpan, depth, d, bar, hoop, hoopSpacing, firstHoop, midSpacing, hoopLength, gravityLeft, gravityRight,
    leftPositive, leftNegative, rightPositive, rightNegative, analysisShear, doubledSeismicShear, designResistance].every(Number.isFinite)
    || Math.min(clearSpan, depth, d, bar, hoop, hoopSpacing, midSpacing, designResistance) <= 0 || d >= depth
    || Math.min(firstHoop, hoopLength, leftPositive, leftNegative, rightPositive, rightNegative) < 0) return undefined;
  const rotatePositive = (leftNegative + rightPositive) / clearSpan;
  const rotateNegative = (leftPositive + rightNegative) / clearSpan;
  const capacityDemand = Math.max(Math.abs(gravityLeft + rotatePositive), Math.abs(gravityRight + rotatePositive),
    Math.abs(gravityLeft - rotateNegative), Math.abs(gravityRight - rotateNegative));
  const governingShear = Math.max(Math.abs(analysisShear),
    system === 'imf' ? Math.min(capacityDemand, Math.abs(doubledSeismicShear)) : capacityDemand);
  const endLimit = Math.min(d / 4, 8 * bar, 24 * hoop, 300);
  const midLimit = d / 2;
  const lengthRequired = 2 * depth;
  const spacing = Math.max(hoopSpacing / endLimit, firstHoop / 50, midSpacing / midLimit, lengthRequired / hoopLength);
  const shearRatio = governingShear / designResistance;
  return { rotatePositive, rotateNegative, capacityDemand, governingShear, endLimit, midLimit, lengthRequired, spacing, shearRatio,
    ratio: Math.max(spacing, shearRatio) };
}

export interface ColumnJointInput {
  /** Column nominal capacities evaluated for the adverse concurrent axial force. */
  columnAbove: number;
  columnBelow: number;
  /** Sum of nominal beam strengths in each sway sense, including effective slab reinforcement. */
  beamPositive: number;
  beamNegative: number;
}
export function checkColumnJoint(i: ColumnJointInput) {
  if (!Object.values(i).every(Number.isFinite) || Math.min(...Object.values(i)) < 0) return undefined;
  const columns = i.columnAbove + i.columnBelow;
  const beams = Math.max(i.beamPositive, i.beamNegative);
  if (columns <= 0 || beams <= 0) return undefined;
  const required = 1.2 * beams;
  return { columns, beams, required, ratio: required / columns };
}

export interface ColumnHoopInput {
  system: 'imf' | 'smf';
  clearHeight: number;
  width: number;
  depth: number;
  bar: number;
  hoop: number;
  /** Max horizontal centre-to-centre distance of restrained longitudinal bars, mm (SMF). */
  crossSpacing: number;
  endSpacing: number;
  firstHoop: number;
  midSpacing: number;
  confinedLength: number;
}
export function checkColumnHoops(i: ColumnHoopInput) {
  const { system, clearHeight, width, depth, bar, hoop, crossSpacing, endSpacing, firstHoop, midSpacing, confinedLength } = i;
  if (![clearHeight, width, depth, bar, hoop, crossSpacing, endSpacing, firstHoop, midSpacing, confinedLength].every(Number.isFinite)
    || Math.min(clearHeight, width, depth, bar, hoop, crossSpacing, endSpacing, midSpacing) <= 0 || firstHoop < 0 || confinedLength <= 0) return undefined;
  const short = Math.min(width, depth), long = Math.max(width, depth);
  const smf = system === 'smf';
  const s0 = Math.max(100, Math.min(150, 100 + (350 - crossSpacing) / 3));
  const limit = smf ? Math.min(short / 4, 6 * bar, s0) : Math.min(short / 2, 8 * bar, 24 * hoop, 300);
  const lengthRequired = Math.max(clearHeight / 6, long, 500);
  const midLimit = smf ? Math.min(6 * bar, 150) : undefined;
  const sectionRatio = smf ? Math.max(300 / short, 0.4 * long / short) : 0;
  const ratio = Math.max(endSpacing / limit, firstHoop / (limit / 2), lengthRequired / confinedLength,
    midLimit ? midSpacing / midLimit : 0, smf ? crossSpacing / 350 : 0, sectionRatio);
  return { limit, midLimit, lengthRequired, sectionRatio, ratio };
}

export interface ColumnSeismicShearInput {
  /** Clear distance between joint faces in metres. */
  clearHeight: number;
  /** Probable capacities at the concurrent Pu; positive magnitudes, kN·m. */
  topPositive: number;
  topNegative: number;
  bottomPositive: number;
  bottomNegative: number;
  /** Biaxial action is checked per frame direction. Inputs are kN. */
  analysisShear: number;
  axialCompression: number;
  area: number;
  fc: number;
  /** Shear resistance with and without concrete contribution, kN. */
  phiVn: number;
  phiVs: number;
}

/** Capacity shear of a special RC moment-frame column, DPT §§5.2.9.5.1–5.2.9.5.3. */
export function checkColumnSeismicShear(i: ColumnSeismicShearInput) {
  const { clearHeight, topPositive, topNegative, bottomPositive, bottomNegative, analysisShear, axialCompression, area, fc, phiVn, phiVs } = i;
  if (!Object.values(i).every(Number.isFinite) || Math.min(clearHeight, area, fc, phiVn) <= 0
    || Math.min(topPositive, topNegative, bottomPositive, bottomNegative, phiVs) < 0 || phiVn < phiVs) return undefined;
  const sway1 = (topPositive + bottomNegative) / clearHeight;
  const sway2 = (topNegative + bottomPositive) / clearHeight;
  const seismicShear = Math.max(sway1, sway2);
  const shear = Math.max(seismicShear, Math.abs(analysisShear));
  const axialLimit = area * fc / 20000;
  const omitConcrete = seismicShear >= shear / 2 && axialCompression < axialLimit;
  const designStrength = omitConcrete ? phiVs : phiVn;
  return { sway1, sway2, seismicShear, shear, axialLimit, omitConcrete, designStrength,
    ratio: designStrength > 0 ? shear / designStrength : Number.POSITIVE_INFINITY };
}
