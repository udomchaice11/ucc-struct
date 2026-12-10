import type { JointEquationMap } from './modal';
import type { AccidentalTorsionCase, NodeDef } from './types';

const caseDirections = [
  { id: 'X+', component: 0, transverse: 'y', sign: 1 },
  { id: 'X-', component: 0, transverse: 'y', sign: -1 },
  { id: 'Y+', component: 1, transverse: 'x', sign: 1 },
  { id: 'Y-', component: 1, transverse: 'x', sign: -1 },
] as const;
const levelKey = (z: number) => Math.round(z * 1e6);

/** Shift horizontal mass points by 5% of their story's transverse extent. The structural constraint map is unchanged. */
export function eccentricMassMaps(
  nodes: NodeDef[], masses: Float64Array, map: JointEquationMap,
  diaphragms: { id: string; ids: number[]; rotation: number }[],
  storyLevels?: readonly number[],
): { id: AccidentalTorsionCase; map: JointEquationMap }[] {
  if (!diaphragms.length) throw new Error('แรงบิดโดยบังเอิญ ±5% ต้องใช้ Rigid Diaphragm ที่ระดับชั้น');
  const floorLevels = storyLevels?.length ? new Set(storyLevels.map(levelKey)) : undefined;
  const floors = new Map<number, { minX: number; maxX: number; minY: number; maxY: number }>();
  const group = new Map<number, { level: number; rotation: number }>();
  for (const diaphragm of diaphragms) {
    const level = levelKey(nodes[diaphragm.ids[0]].z);
    if (diaphragm.ids.some((i) => levelKey(nodes[i].z) !== level)) throw new Error(`Diaphragm ${diaphragm.id}: จุดต่อสำหรับวิเคราะห์แรงบิดต้องอยู่ระดับเดียวกัน`);
    if (floorLevels && !floorLevels.has(level)) continue;
    const limits = floors.get(level) ?? { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
    for (const i of diaphragm.ids) {
      const { x, y } = nodes[i];
      limits.minX = Math.min(limits.minX, x); limits.maxX = Math.max(limits.maxX, x);
      limits.minY = Math.min(limits.minY, y); limits.maxY = Math.max(limits.maxY, y);
      group.set(i, { level, rotation: diaphragm.rotation });
    }
    floors.set(level, limits);
  }
  if (!group.size) throw new Error('แรงบิดโดยบังเอิญ ±5% ต้องใช้ Rigid Diaphragm ที่ระดับชั้น');
  for (const [i, mass] of masses.entries()) {
    if (mass > 1e-9 && (map[i * 6].length || map[i * 6 + 1].length)
      && (floorLevels ?? floors).has(levelKey(nodes[i].z)) && !group.has(i)) {
      throw new Error(`จุดต่อ ${nodes[i].id} มีมวลในชั้นแต่ยังไม่ได้กำหนด Rigid Diaphragm`);
    }
  }
  return caseDirections.map(({ id, component, transverse, sign }) => {
    const inertia = [...map];
    for (const [i, { level, rotation }] of group) {
      if (!(masses[i] > 0)) continue;
      const checked = floors.get(level)!;
      const span = transverse === 'x' ? checked.maxX - checked.minX : checked.maxY - checked.minY;
      if (!(span > 0)) continue;
      // Translate the entire lump, including the cross coupling to the other horizontal direction.
      const d = component === 0 ? -sign * span * 0.05 : sign * span * 0.05;
      const dof = i * 6 + component;
      const previous = map[dof];
      if (!previous.length) continue;
      const term = previous.find((t) => t.eq === rotation);
      inertia[dof] = [...previous.filter((t) => t.eq !== rotation), { eq: rotation, c: (term?.c ?? 0) + d }];
    }
    return { id, map: inertia };
  });
}
