import { thaiResponseSpectrum, type SpectrumDirection } from './responseSpectrum';
import type { BuildingParams } from './generate';
import type { ThaiSeismicInput } from './thai';
import type { AccidentalTorsionCase, AnalysisResult, Model } from './types';

const TOL = 1e-6;
const AXES = ['X', 'Y'] as const;
type Axis = typeof AXES[number];
export type DptDriftSystem = 'other' | 'drift-tolerant' | 'masonry-cantilever' | 'masonry-other';
export const DPT_DRIFT_SYSTEMS: Record<DptDriftSystem, string> = {
  other: 'โครงสร้างอื่น ๆ ตามตาราง 2.11-1',
  'drift-tolerant': 'อาคารไม่เกิน 4 ชั้นและองค์ประกอบรองรับ drift ได้',
  'masonry-cantilever': 'ผนังอิฐก่อรับแรงเฉือนแบบยื่น',
  'masonry-other': 'ผนังอิฐก่อรับแรงเฉือนแบบอื่น',
};

export function dptInputForBuilding(seismic: BuildingParams['seismic']): ThaiSeismicInput {
  return { Ss: seismic.Ss ?? 0.3, S1: seismic.S1 ?? 0.1, site: seismic.site ?? 'D',
    Ie: seismic.Ie ?? 1, system: seismic.system ?? 'rc-imf',
    sds: seismic.sds, sd1: seismic.sd1, basinZone: seismic.basinZone, basinDamping: seismic.basinDamping };
}

export function dptAllowableDrift(importance: number, stories: number, system: DptDriftSystem): number | null {
  const column = [1, 1.25, 1.5].indexOf(importance);
  if (column < 0 || !Number.isInteger(stories) || stories < 1) return null;
  if (system === 'masonry-cantilever') return 0.01;
  if (system === 'masonry-other') return 0.007;
  if (system === 'drift-tolerant' && stories === 1) return Infinity;
  if (system === 'drift-tolerant' && stories <= 4) return [0.025, 0.02, 0.015][column];
  return [0.02, 0.015, 0.01][column];
}

/** DPT §3.8, using a matched first-order equivalent static shear and design drift, and β = 1. */
export function dptStabilityCoefficient(P: number, drift: number, V: number, height: number, Cd: number) {
  if (![P, drift, V, height, Cd].every(Number.isFinite) || P < 0 || drift < 0 || V <= 0 || height <= 0 || Cd <= 0) return null;
  const theta = P * drift / (V * height * Cd);
  const limit = Math.min(0.25, 0.5 / Cd);
  if (theta > limit) return { theta, limit, status: 'exceeds' as const };
  if (theta > 0.1) return { theta, limit, status: 'include-p-delta' as const, amplification: 1 / (1 - theta) };
  return { theta, limit, status: 'within' as const, amplification: 1 };
}

function staticStability(model: Model, analysis: AnalysisResult) {
  const seismic = model.meta?.lateral?.seismic;
  const levels = [...(model.meta?.stories ?? [])].sort((a, b) => a.z - b.z);
  const rows: { axis: Axis; name: string; height: number; P: number; V: number; elasticDrift: number;
    drift: number; Cd: number; importance: number; check: NonNullable<ReturnType<typeof dptStabilityCoefficient>> }[] = [];
  const messages: string[] = [];
  if (model.analysis?.dim && model.analysis.dim !== '3D') return { rows, messages: ['ใช้ผลวิเคราะห์อาคาร 3D สำหรับตรวจเสถียรภาพรายชั้น'] };
  if (seismic?.method !== 'thai' || !seismic.massSource || !seismic.Cd || !seismic.Ie || levels.length < 2) {
    return { rows, messages: ['ค่า θ ใช้กรณีแรงสถิตเทียบเท่า EX/EY จากการตั้งค่า มยผ. และ Mass Source ของโมเดล'] };
  }
  const { Cd, Ie } = seismic;
  const nodes = new Map(model.nodes.map((node, i) => [node.id, { ...node, i }]));
  const connected = new Set([...model.members.flatMap(({ i, j }) => [i, j]), ...(model.shells ?? []).flatMap((shell) => shell.nodes)]);
  const active = [...connected].flatMap((id) => nodes.has(id) ? [nodes.get(id)!] : []);
  const diaphragmByNode = new Map((model.diaphragms ?? []).flatMap((dia) => dia.nodes.map((id) => [id, dia.id] as const)));
  const stories = levels.map((level) => {
    const joints = active.filter((node) => Math.abs(node.z - level.z) < TOL);
    const data = seismic.levels.find((row) => Math.abs(row.z - level.z) < TOL);
    const first = diaphragmByNode.get(joints[0]?.id);
    return { ...level, joints, data, diaphragm: joints.length > 1 && first
      && joints.every((joint) => diaphragmByNode.get(joint.id) === first) ? first : undefined };
  });
  for (const [q, axis] of AXES.entries()) {
    const id = `E${axis}`;
    const result = analysis.cases[id];
    const loadCase = model.cases.find((item) => item.id === id);
    const loads = model.nodalLoads.filter((load) => load.case === id);
    if (!result || !loads.length || loadCase?.kind !== 'seismic' || loadCase.selfWeight
      || loads.some((load) => !load.generatedSeismic || load.F.some((value, k) => value !== 0 && k !== q && k !== 5))
      || model.memberLoads.some((load) => load.case === id) || model.shellLoads?.some((load) => load.case === id)) {
      messages.push(`ทิศ ${axis} ใช้ผล ${id} ที่สร้างจาก Mass Source โดยตรง`);
      continue;
    }
    if (analysis.secondOrder?.source === 'case' && analysis.secondOrder.id === id) {
      messages.push(`ทิศ ${axis} ต้องใช้ผล ${id} เชิงเส้นสำหรับสูตรที่แสดง`);
      continue;
    }
    if (!stories[0].joints.length || stories[0].joints.some((node) => Math.abs(result.disp[6 * node.i + q]) > 1e-8)) {
      messages.push(`ทิศ ${axis} ใช้ฐานที่การเคลื่อนตัวแนวราบเป็นศูนย์สำหรับตรวจ Δ ที่ชั้นแรก`);
      continue;
    }
    const forceAt = stories.map((story) => loads.reduce((sum, load) => {
      const node = nodes.get(load.node);
      return node && Math.abs(node.z - story.z) < TOL ? sum + load.F[q] : sum;
    }, 0));
    if (Math.abs(forceAt.reduce((sum, value) => sum + value, 0) - loads.reduce((sum, load) => sum + load.F[q], 0)) > TOL) {
      messages.push(`ทิศ ${axis} พบแรง ${id} นอกระดับชั้น ตรวจการกระจายแรงสถิตเทียบเท่า`);
      continue;
    }
    const centerMotion = stories.map((story, i) => {
      if (!i) return 0;
      const master = story.diaphragm && result.dia?.[story.diaphragm];
      const center = story.data?.center;
      if (!master || !center) return undefined;
      const force = forceAt[i];
      if (Math.abs(force - (story.data?.F ?? 0)) > TOL * Math.max(1, force)) return undefined;
      const torque = loads.reduce((sum, load) => {
        const node = nodes.get(load.node);
        return node && Math.abs(node.z - story.z) < TOL
          ? sum + load.F[5] + (q === 0 ? -(node.y - center.y) : node.x - center.x) * load.F[q] : sum;
      }, 0);
      if (Math.abs(torque) > TOL * Math.max(1, force)) return undefined;
      return q === 0 ? master.ux - (center.y - master.y) * master.rz : master.uy + (center.x - master.x) * master.rz;
    });
    let P = 0, V = 0;
    for (let i = stories.length - 1; i >= 1; i--) {
      P += stories[i].data?.W ?? NaN;
      V += forceAt[i];
      const upper = centerMotion[i], lower = centerMotion[i - 1];
      if (upper === undefined || lower === undefined) {
        messages.push(`${id} · ${stories[i].name} ต้องมี Rigid Diaphragm ครบชั้นและแรงกระทำผ่านศูนย์กลางมวล`);
        continue;
      }
      const height = stories[i].z - stories[i - 1].z;
      const elasticDrift = Math.abs(upper - lower);
      const drift = elasticDrift * Cd / Ie;
      const check = dptStabilityCoefficient(P, drift, Math.abs(V), height, Cd);
      if (check) rows.push({ axis, name: stories[i].name, height, P, V: Math.abs(V), elasticDrift, drift, Cd, importance: Ie, check });
    }
  }
  return { rows, messages };
}

export function dptSeismicReview(model: Model, analysis: AnalysisResult, input: ThaiSeismicInput, system: DptDriftSystem) {
  const levels = [...(model.meta?.stories ?? [])].sort((a, b) => a.z - b.z);
  const limit = dptAllowableDrift(input.Ie, levels.length - 1, system);
  const scenarios: { key: AccidentalTorsionCase | 'center'; directions: SpectrumDirection[] }[] = [];
  const messages: string[] = [];
  if (analysis.modal) {
    for (const key of ['center', 'X+', 'X-', 'Y+', 'Y-'] as const) {
      const modal = key === 'center' ? analysis.modal : analysis.eccentricModal?.[key];
      if (!modal) continue;
      try {
        scenarios.push({ key, directions: thaiResponseSpectrum(model, modal, input).directions });
      } catch (error) {
        messages.push(`${key} · ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  } else messages.push('เปิด Modal เพื่อคำนวณเกณฑ์ drift จาก Response Spectrum');
  if (!analysis.eccentricModal && analysis.modal) messages.push('ผลตรวจ drift ใช้ทั้งสองกรณีเยื้องศูนย์มวลของแต่ละทิศและมวลมีส่วนร่วมอย่างน้อย 90%');
  const drift = AXES.flatMap((axis) => levels.slice(1).map((level, i) => {
    const height = level.z - levels[i].z;
    const candidates = scenarios.flatMap(({ key, directions }) => {
      if (key !== 'center' && key[0] !== axis) return [];
      const direction = directions.find((item) => item.axis === axis);
      const row = direction?.storeys.find((item) => Math.abs(item.z - level.z) < TOL);
      return direction && row?.drift !== undefined && Number.isFinite(row.drift) ? [{ key, delta: row.drift, adequate: direction.massRatio >= 0.9 - 1e-9 }] : [];
    });
    const peak = candidates.reduce<typeof candidates[number] | undefined>((max, item) => !max || item.delta > max.delta ? item : max, undefined);
    const complete = ['+', '-'].every((sign) => candidates.some((item) => item.key === `${axis}${sign}` && item.adequate));
    const allowed = limit !== null && Number.isFinite(limit) ? limit * height : undefined;
    const status = allowed !== undefined && peak && peak.delta > allowed ? 'exceeds'
      : limit === Infinity ? 'exempt' : allowed !== undefined && complete ? 'within' : 'review';
    return { axis, name: level.name, height, drift: peak?.delta, scenario: peak?.key, allowed, status };
  }));
  if (!scenarios.length) drift.length = 0;
  return { stability: staticStability(model, analysis), drift, limit, system, importance: input.Ie, messages };
}
