import { memberAxes, memberEnds } from './frame';
import type { MemberDef, Model, NodeDef } from './types';

export function applyMassSource(model: Model, factors: Record<string, number>): string | undefined {
  const seismic = model.meta?.lateral?.seismic;
  const stories = model.meta?.stories?.slice(1);
  if (!model.meta || !seismic || !stories?.length) return 'Mass Source ต้องใช้กับโมเดลอาคารที่เปิดแรงแผ่นดินไหว';
  if (model.nodalLoads.some((load) => !load.generatedSeismic && (load.case === 'EX' || load.case === 'EY'))) return 'พบแรง EX/EY ที่ไม่ได้สร้างจากวิซาร์ด ระบบจึงเก็บแรงเดิมไว้';
  const weights = stories.map(() => 0);
  const firstMoments = stories.map(() => [0, 0]);
  const byCase = stories.map(() => Object.create(null) as Record<string, number>);
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  const sections = new Map(model.sections.map((section) => [section.id, section]));
  const materials = new Map(model.materials.map((material) => [material.id, material]));
  const members = new Map<string, { L: number; R: Float64Array; i: NodeDef; j: NodeDef; member: MemberDef }>();
  for (const member of model.members) {
    const a = nodes.get(member.i), b = nodes.get(member.j);
    if (!a || !b) return `Mass Source: ตรวจจุดต่อของสมาชิก ${member.id}`;
    const [i, j] = memberEnds(a, b, member.offset);
    if (Math.hypot(j[0] - i[0], j[1] - i[1], j[2] - i[2]) <= 1e-9) return `Mass Source: ตรวจความยาวของสมาชิก ${member.id}`;
    members.set(member.id, { ...memberAxes(i, j, member.angle), i: a, j: b, member });
  }
  const base = model.meta.stories![0].z;
  const add = (node: NodeDef, caseId: string, weight: number) => {
    if (node.z <= base + 1e-6 || !weight) return;
    let closest = 0;
    for (let i = 1; i < stories.length; i++) {
      if (Math.abs(stories[i].z - node.z) < Math.abs(stories[closest].z - node.z)) closest = i;
    }
    weights[closest] += weight;
    firstMoments[closest][0] += weight * node.x;
    firstMoments[closest][1] += weight * node.y;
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
  const distribute = (entry: { L: number; i: NodeDef; j: NodeDef; member: MemberDef }, id: string, a: number, b: number, w1: number, w2: number) => {
    if (b <= a) return;
    const span = entry.L * (b - a);
    const total = span * (w1 + w2) / 2;
    const endJ = span * (a * (w1 + w2) / 2 + (b - a) * (w1 + 2 * w2) / 6);
    add(entry.i, id, total - endJ);
    add(entry.j, id, endJ);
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
      for (const id of shell.nodes) add(nodes.get(id)!, loadCase.id, weight / 4);
    }
  }
  for (const load of model.memberLoads) {
    const entry = members.get(load.member);
    const loadCase = model.cases.find((item) => item.id === load.case);
    const factor = factors[load.case] ?? 0;
    if (!entry || !loadCase || !factor || ['wind', 'seismic'].includes(loadCase.kind)) continue;
    const vertical = load.dir === 'GZ' ? 1 : load.dir === 'L1' ? entry.R[2]
      : load.dir === 'L2' ? entry.R[5] : load.dir === 'L3' ? entry.R[8] : 0;
    if (!vertical) continue;
    distribute(entry, load.case, Math.max(0, Math.min(1, load.a ?? 0)), Math.max(0, Math.min(1, load.b ?? 1)),
      -load.w * factor * vertical, -(load.w2 ?? load.w) * factor * vertical);
  }
  for (const load of model.nodalLoads) {
    const node = nodes.get(load.node);
    const loadCase = model.cases.find((item) => item.id === load.case);
    if (node && loadCase && !['wind', 'seismic'].includes(loadCase.kind)) add(node, load.case, -(factors[load.case] ?? 0) * load.F[2]);
  }
  for (const load of model.shellLoads ?? []) {
    const entry = shellAreas.get(load.shell);
    const loadCase = model.cases.find((item) => item.id === load.case);
    const factor = factors[load.case] ?? 0;
    if (!entry || !loadCase || !(factor > 0) || ['wind', 'seismic'].includes(loadCase.kind)) continue;
    const weight = -load.pressure * (load.dir === 'GZ' ? entry.area : entry.verticalArea) * factor;
    for (const id of entry.shell.nodes) add(nodes.get(id)!, load.case, weight / 4);
  }
  const W = weights.reduce((sum, weight) => sum + weight, 0);
  const denominator = weights.reduce((sum, weight, i) => sum + weight * (stories[i].z - base) ** seismic.k, 0);
  if (!(W > 0) || !Number.isFinite(denominator) || denominator <= 0 || weights.some((weight) => weight < 0 || !Number.isFinite(weight))) return 'Mass Source ให้ผลรวมน้ำหนักเป็นศูนย์หรือมีน้ำหนักชั้นติดลบ ระบบยังใช้แรงชุดเดิม';
  const V = seismic.Cs * W;
  const levels = stories.map((story, i) => ({
    story: story.name, z: story.z, W: weights[i],
    F: V * weights[i] * (story.z - base) ** seismic.k / denominator,
    byCase: byCase[i],
    center: weights[i] > 0 ? { x: firstMoments[i][0] / weights[i], y: firstMoments[i][1] / weights[i] } : undefined,
  }));
  const newLoads = model.nodalLoads.filter((load) => !(load.generatedSeismic && (load.case === 'EX' || load.case === 'EY')));
  const connected = new Set([...model.members.flatMap((member) => [member.i, member.j]), ...(model.shells ?? []).flatMap((shell) => shell.nodes)]);
  const diaphragmByNode = new Map((model.diaphragms ?? []).flatMap((dia) => dia.nodes.map((node) => [node, dia.id] as const)));
  const fixedRotation = new Set(model.supports.filter((support) => support.fix[5]).map((support) => support.node));
  for (const level of levels) {
    const joints = model.nodes.filter((node) => connected.has(node.id) && Math.abs(node.z - level.z) < 1e-6);
    if (!joints.length && level.F > 0) return `ชั้น ${level.story} ไม่มีจุดต่อสำหรับกระจายแรงแผ่นดินไหว`;
    if (!level.F) continue;
    const group = diaphragmByNode.get(joints[0].id);
    const rigid = group && joints.length > 1 && joints.every(({ id }) => diaphragmByNode.get(id) === group && !fixedRotation.has(id));
    const unitForce = level.F / joints.length;
    const cx = joints.reduce((sum, joint) => sum + joint.x, 0) / joints.length;
    const cy = joints.reduce((sum, joint) => sum + joint.y, 0) / joints.length;
    // Equal forces plus the difference in torque reproduce a force through the mass center on a rigid floor.
    const mx = rigid && level.center ? -(level.center.y - cy) * level.F : 0;
    const my = rigid && level.center ? (level.center.x - cx) * level.F : 0;
    for (const node of joints) {
      newLoads.push({ case: 'EX', node: node.id, F: [unitForce, 0, 0, 0, 0, mx / joints.length], generatedSeismic: true });
      newLoads.push({ case: 'EY', node: node.id, F: [0, unitForce, 0, 0, 0, my / joints.length], generatedSeismic: true });
    }
  }
  model.nodalLoads = newLoads;
  model.meta = { ...model.meta, baseShear: V, seismicWeight: [0, ...weights],
    lateral: { ...model.meta.lateral!, seismic: { ...seismic, W, V, levels, massSource: factors } },
  };
}
