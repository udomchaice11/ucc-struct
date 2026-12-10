import { dptSpectrumSa, thaiSeismic, type ThaiSeismicInput } from './thai';
import type { ModalResult, Model } from './types';

const GRAVITY = 9.80665;
const STOREY_TOLERANCE = 1e-6;
export type SpectrumCombination = 'auto' | 'CQC' | 'SRSS';

export interface SpectrumMode {
  number: number;
  period: number;
  Sa: number;
  baseShear: number;
  effectiveMassRatio: number;
}

export interface SpectrumDirection {
  axis: 'X' | 'Y';
  modes: SpectrumMode[];
  referenceMode: number;
  modalPeriod: number;
  staticPeriod: number;
  effectiveWeight: number;
  massRatio: number;
  staticBaseShear: number;
  minimumBaseShear: number;
  modalBaseShear: number;
  scaledBaseShear: number;
  scale: number;
  storeys: { name: string; z: number; displacement: number; drift?: number; driftRatio?: number }[];
}

export interface SpectrumResult {
  method: Exclude<SpectrumCombination, 'auto'>;
  closeModes: boolean;
  damping: number;
  approximatePeriod: number;
  directions: SpectrumDirection[];
  warnings: string[];
}

/** Equal damping is used for all modal ordinates. DPT 1301/1302-61 equation 4.2-8. */
export function cqcCorrelation(firstPeriod: number, secondPeriod: number, damping: number) {
  const r = Math.min(firstPeriod, secondPeriod) / Math.max(firstPeriod, secondPeriod);
  return (8 * damping ** 2 * (1 + r) * r ** 1.5) / ((1 - r * r) ** 2 + 4 * damping ** 2 * r * (1 + r) ** 2);
}

function combinePeak(values: ArrayLike<number>, correlation?: Float64Array[]) {
  let total = 0;
  for (let i = 0; i < values.length; i++) {
    total += values[i] ** 2;
    if (correlation) for (let j = 0; j < i; j++) total += 2 * values[i] * values[j] * correlation[i][j];
  }
  return Math.sqrt(Math.max(0, total));
}

/** Translational RSA summary for one previously solved 3D model. Quantities are component peak magnitudes. */
export function thaiResponseSpectrum(
  model: Model,
  modal: ModalResult,
  input: ThaiSeismicInput,
  options: { combination?: SpectrumCombination; referenceModes?: Partial<Record<'X' | 'Y', number>> } = {},
): SpectrumResult {
  if (model.analysis?.dim && model.analysis.dim !== '3D') throw new Error('Response Spectrum ใช้ผล Modal ของโครง 3D');
  if (!modal.modes.length || !(modal.horizontalMass > 0) || !Number.isFinite(modal.horizontalMass)) throw new Error('Response Spectrum ต้องใช้โหมดที่มีมวลในแนวราบ');
  const nodes = model.nodes;
  const levels = model.meta?.stories?.length ? [...model.meta.stories].sort((a, b) => a.z - b.z) : [];
  if (levels.length < 2) throw new Error('กำหนดระดับฐานและชั้นอาคารก่อนคำนวณ Response Spectrum');
  const H = levels[levels.length - 1].z - levels[0].z;
  if (!(H > 0) || !Number.isFinite(H) || !(input.Ie > 0) || !Number.isFinite(input.Ie)) throw new Error('ตรวจความสูงและตัวประกอบความสำคัญของอาคาร');
  const criteria = thaiSeismic(input, H);
  const damping = input.basinDamping === 2.5 ? 2.5 : 5;
  const spectrum = { SDS: criteria.SDS, SD1: criteria.SD1, basinZone: input.basinZone, damping } as const;
  if (![criteria.SDS, criteria.SD1].every((value) => Number.isFinite(value) && value > 0)) throw new Error('ตรวจข้อมูลสเปกตรัม SDS และ SD1');

  const modes = modal.modes.map((mode, i) => {
    if (!(mode.period > 0) || !Number.isFinite(mode.period) || mode.displacement.length !== nodes.length * 6) throw new Error(`ตรวจผล Modal ของโหมด ${i + 1}`);
    const Sa = dptSpectrumSa(spectrum, mode.period, 'dynamic');
    if (Sa === undefined) throw new Error(`โหมด ${i + 1} มีคาบ ${mode.period.toFixed(3)} s อยู่นอกช่วงตารางพลศาสตร์ของแอ่งกรุงเทพฯ (0.01–6 s)`);
    return { ...mode, number: i + 1, Sa };
  });
  const closeModes = modes.some((mode, i) => modes.slice(0, i).some((prior) => Math.max(prior.period, mode.period) / Math.min(prior.period, mode.period) <= 1.5));
  if (closeModes && options.combination === 'SRSS') throw new Error('พบโหมดที่มีคาบใกล้กัน ข้อ 4.2.3 กำหนดให้ใช้ CQC');
  const method = options.combination === 'CQC' || closeModes ? 'CQC' : 'SRSS';
  const correlation = method === 'CQC' ? modes.map((mode, i) => Float64Array.from({ length: i }, (_, j) =>
    cqcCorrelation(mode.period, modes[j].period, damping / 100))) : undefined;

  const jointsByLevel: number[][] = levels.map(() => []);
  const levelByJoint = new Int32Array(nodes.length).fill(-1);
  const jointById = new Map(nodes.map((node, index) => [node.id, index]));
  for (const [i, node] of nodes.entries()) {
    const level = levels.findIndex((item) => Math.abs(item.z - node.z) <= STOREY_TOLERANCE);
    if (level >= 0) {
      jointsByLevel[level].push(i);
      levelByJoint[i] = level;
    }
  }
  const columnPairs: [number, number][][] = levels.map(() => []);
  for (const member of model.members) {
    const i = jointById.get(member.i), j = jointById.get(member.j);
    if (i === undefined || j === undefined) continue;
    if (member.kind !== 'column' && Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y) > STOREY_TOLERANCE) continue;
    const lower = Math.min(levelByJoint[i], levelByJoint[j]), upper = Math.max(levelByJoint[i], levelByJoint[j]);
    if (lower >= 0 && upper === lower + 1) columnPairs[upper].push([i, j]);
  }

  const warnings: string[] = [];
  const sample = new Float64Array(modes.length);
  const effectiveWeight = modal.horizontalMass * GRAVITY;
  const directions: SpectrumDirection[] = [];
  for (const [q, axis] of (['X', 'Y'] as const).entries()) {
    const contributions = modes.map((mode) => {
      const effectiveMass = (mode.participation[q] ?? 0) ** 2;
      return {
        number: mode.number, period: mode.period, Sa: mode.Sa,
        baseShear: mode.Sa * GRAVITY * effectiveMass * criteria.Ie / criteria.R,
        effectiveMassRatio: effectiveMass / modal.horizontalMass,
      };
    });
    const dominant = contributions.reduce((best, mode) => mode.effectiveMassRatio > best.effectiveMassRatio ? mode : best);
    const massRatio = contributions.reduce((sum, mode) => sum + mode.effectiveMassRatio, 0);
    if (massRatio < 0.9 - 1e-9) warnings.push(`ทิศ ${axis}: มวลมีส่วนร่วม ${(100 * massRatio).toFixed(2)}% จากเกณฑ์อย่างน้อย 90% ข้อ 4.2.1`);
    if (!(dominant.effectiveMassRatio > 1e-12)) continue;
    const reference = options.referenceModes?.[axis] === undefined ? dominant : contributions.find((mode) => mode.number === options.referenceModes![axis]);
    if (!reference || !(reference.effectiveMassRatio > 1e-12)) throw new Error(`เลือกโหมดอ้างอิงที่มีมวลมีส่วนร่วมในทิศ ${axis}`);
    const modalPeriod = reference.period;
    const staticPeriod = Math.min(modalPeriod, 1.5 * criteria.T);
    const Sa = dptSpectrumSa(spectrum, staticPeriod, 'static');
    if (Sa === undefined) throw new Error(`T อ้างอิงทิศ ${axis} อยู่นอกช่วงตารางสถิตแอ่งกรุงเทพฯ (0.01–6 s)`);
    const staticBaseShear = effectiveWeight * Math.max(0.01, Sa * criteria.Ie / criteria.R);
    const minimumBaseShear = 0.85 * staticBaseShear;
    const modalBaseShear = combinePeak(contributions.map((mode) => mode.baseShear), correlation);
    if (!(modalBaseShear > 0) || !Number.isFinite(modalBaseShear)) throw new Error(`Response Spectrum ไม่พบแรงเฉือนฐานทิศ ${axis}`);
    const scale = Math.max(1, minimumBaseShear / modalBaseShear);

    const displacementFactor = modes.map((mode) =>
      mode.Sa * GRAVITY * (mode.period / (2 * Math.PI)) ** 2 * (mode.participation[q] ?? 0) * criteria.Cd / criteria.R);
    function peakAt(joint: number, other?: number) {
      for (let k = 0; k < modes.length; k++) {
        const u = modes[k].displacement;
        sample[k] = (u[6 * joint + q] - (other === undefined ? 0 : u[6 * other + q])) * displacementFactor[k];
      }
      return combinePeak(sample, correlation);
    }
    const storeys = levels.flatMap(({ name, z }, k) => {
      if (!jointsByLevel[k].length) return [];
      let displacement = 0;
      for (const i of jointsByLevel[k]) displacement = Math.max(displacement, peakAt(i));
      if (!columnPairs[k].length) return [{ name, z, displacement }];
      let drift = 0;
      for (const [i, j] of columnPairs[k]) drift = Math.max(drift, peakAt(i, j));
      return [{ name, z, displacement, drift, driftRatio: drift / (z - levels[k - 1].z) }];
    });
    directions.push({ axis, modes: contributions, referenceMode: reference.number, modalPeriod, staticPeriod, effectiveWeight, massRatio,
      staticBaseShear, minimumBaseShear, modalBaseShear, scaledBaseShear: scale * modalBaseShear, scale, storeys });
  }
  if (!directions.length) throw new Error('ไม่พบโหมดที่มีมวลมีส่วนร่วมในแนวราบ');
  return { method, closeModes, damping, approximatePeriod: criteria.T, directions, warnings };
}
