import { memberEnds } from './frame';
import type { MemberDef, Model } from './types';

export function applyMassSource(model: Model, factors: Record<string, number>): string | undefined {
  const seismic = model.meta?.lateral?.seismic;
  const stories = model.meta?.stories?.slice(1);
  if (!model.meta || !seismic || !stories?.length) return 'Mass Source ต้องใช้กับโมเดลอาคารที่เปิดแรงแผ่นดินไหว';
  if (model.nodalLoads.some((load) => !load.generatedSeismic && (load.case === 'EX' || load.case === 'EY'))) return 'พบแรง EX/EY ที่ไม่ได้สร้างจากวิซาร์ด ระบบจึงเก็บแรงเดิมไว้';
  const weights = stories.map(() => 0);
  const byCase = stories.map(() => Object.create(null) as Record<string, number>);
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  const sections = new Map(model.sections.map((section) => [section.id, section]));
  const materials = new Map(model.materials.map((material) => [material.id, material]));
  const members = new Map(model.members.map((member) => {
    const a = nodes.get(member.i)!, b = nodes.get(member.j)!;
    const [i, j] = memberEnds(a, b, member.offset);
    return [member.id, { length: Math.hypot(j[0] - i[0], j[1] - i[1], j[2] - i[2]), zi: a.z, zj: b.z, member }] as const;
  }));
  const add = (z: number, caseId: string, weight: number) => {
    if (z <= (model.meta!.stories?.[0]?.z ?? 0) + 1e-6 || !weight) return;
    let closest = 0;
    for (let i = 1; i < stories.length; i++) {
      if (Math.abs(stories[i].z - z) < Math.abs(stories[closest].z - z)) closest = i;
    }
    weights[closest] += weight;
    byCase[closest][caseId] = (byCase[closest][caseId] ?? 0) + weight;
  };
  const shellAreas = new Map((model.shells ?? []).map((shell) => {
    const [a, b, c, d] = shell.nodes.map((id) => nodes.get(id)!);
    const normalArea = [
      ((b.y - d.y) * (c.z - a.z) - (b.z - d.z) * (c.y - a.y)) / 2,
      ((b.z - d.z) * (c.x - a.x) - (b.x - d.x) * (c.z - a.z)) / 2,
      ((b.x - d.x) * (c.y - a.y) - (b.y - d.y) * (c.x - a.x)) / 2,
    ];
    return [shell.id, { shell, area: Math.hypot(...normalArea), verticalArea: normalArea[2] }] as const;
  }));
  const distribute = (entry: { length: number; zi: number; zj: number; member: MemberDef }, id: string, a: number, b: number, w1: number, w2: number) => {
    const span = entry.length * (b - a);
    const total = span * (w1 + w2) / 2;
    const endJ = span * (a * (w1 + w2) / 2 + (b - a) * (w1 + 2 * w2) / 6);
    add(entry.zi, id, total - endJ);
    add(entry.zj, id, endJ);
  };
  for (const loadCase of model.cases) {
    const factor = factors[loadCase.id] ?? 0;
    if (!(factor > 0) || !Number.isFinite(factor) || ['wind', 'seismic'].includes(loadCase.kind)) continue;
    if (loadCase.selfWeight) for (const entry of members.values()) {
      const w = (materials.get(entry.member.material)?.gamma ?? 0) * (sections.get(entry.member.section)?.A ?? 0) * loadCase.selfWeight * factor;
      distribute(entry, loadCase.id, 0, 1, w, w);
    }
    if (loadCase.selfWeight) for (const { shell, area } of shellAreas.values()) {
      if (shell.selfWeight === false) continue;
      const weight = area * shell.thickness * (materials.get(shell.material)?.gamma ?? 0) * loadCase.selfWeight * factor;
      for (const id of shell.nodes) add(nodes.get(id)!.z, loadCase.id, weight / 4);
    }
  }
  for (const load of model.memberLoads) {
    const entry = members.get(load.member);
    const loadCase = model.cases.find((item) => item.id === load.case);
    const factor = factors[load.case] ?? 0;
    if (!entry || !loadCase || !factor || load.dir !== 'GZ' || ['wind', 'seismic'].includes(loadCase.kind)) continue;
    distribute(entry, load.case, load.a ?? 0, load.b ?? 1, -load.w * factor, -(load.w2 ?? load.w) * factor);
  }
  for (const load of model.nodalLoads) {
    const node = nodes.get(load.node);
    const loadCase = model.cases.find((item) => item.id === load.case);
    if (node && loadCase && !['wind', 'seismic'].includes(loadCase.kind)) add(node.z, load.case, -(factors[load.case] ?? 0) * load.F[2]);
  }
  for (const load of model.shellLoads ?? []) {
    const entry = shellAreas.get(load.shell);
    const loadCase = model.cases.find((item) => item.id === load.case);
    const factor = factors[load.case] ?? 0;
    if (!entry || !loadCase || !(factor > 0) || ['wind', 'seismic'].includes(loadCase.kind)) continue;
    const weight = -load.pressure * (load.dir === 'GZ' ? entry.area : entry.verticalArea) * factor;
    for (const id of entry.shell.nodes) add(nodes.get(id)!.z, load.case, weight / 4);
  }
  const W = weights.reduce((sum, weight) => sum + weight, 0);
  const denominator = weights.reduce((sum, weight, i) => sum + weight * stories[i].z ** seismic.k, 0);
  if (!(W > 0) || !Number.isFinite(denominator) || denominator <= 0 || weights.some((weight) => weight < 0 || !Number.isFinite(weight))) return 'Mass Source ให้ผลรวมน้ำหนักเป็นศูนย์หรือมีน้ำหนักชั้นติดลบ ระบบยังใช้แรงชุดเดิม';
  const V = seismic.Cs * W;
  const levels = stories.map((story, i) => ({
    story: story.name, z: story.z, W: weights[i],
    F: V * weights[i] * story.z ** seismic.k / denominator,
    byCase: byCase[i],
  }));
  const newLoads = model.nodalLoads.filter((load) => !(load.generatedSeismic && (load.case === 'EX' || load.case === 'EY')));
  for (const level of levels) {
    const joints = model.nodes.filter((node) => Math.abs(node.z - level.z) < 1e-6);
    if (!joints.length && level.F > 0) return `ชั้น ${level.story} ไม่มีจุดต่อสำหรับกระจายแรงแผ่นดินไหว`;
    for (const node of joints) {
      newLoads.push({ case: 'EX', node: node.id, F: [level.F / joints.length, 0, 0, 0, 0, 0], generatedSeismic: true });
      newLoads.push({ case: 'EY', node: node.id, F: [0, level.F / joints.length, 0, 0, 0, 0], generatedSeismic: true });
    }
  }
  model.nodalLoads = newLoads;
  model.meta = { ...model.meta, baseShear: V, seismicWeight: [0, ...weights],
    lateral: { ...model.meta.lateral!, seismic: { ...seismic, W, V, levels, massSource: factors } },
  };
}
