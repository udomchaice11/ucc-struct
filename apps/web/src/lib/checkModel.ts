import { memberEnds, slabLoadForCase, unsupportedSlabEdges, type Model } from '@udomstr/solver';
import { MAX_NODES } from './modelSize';

export type ModelIssue = { message: string; member?: string; node?: string; slab?: string };
export function checkModel(model: Model): ModelIssue[] {
  const errors: ModelIssue[] = [...(model.meta?.ptErrors ?? []), ...(model.meta?.meshErrors ?? [])].map((message) => ({ message }));
  const issue = (message: string, target?: Omit<ModelIssue, 'message'>) => errors.push({ message, ...target });
  for (const [id, item] of Object.entries(model.meta?.cfdWind ?? {})) {
    if (item.stale) issue(`${id}: คำนวณ CFD ใหม่ให้ตรงกับกรอบอาคารและระดับชั้นก่อน Run`);
  }
  if (model.meta?.lateral?.seismicInputError) issue(model.meta.lateral.seismicInputError);
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  const sections = new Set(model.sections.map((section) => section.id));
  const materials = new Set(model.materials.map((material) => material.id));
  if (nodes.size > MAX_NODES) issue(`โมเดลเกิน ${MAX_NODES.toLocaleString()} จุดต่อ · ลองเลือกวิเคราะห์ XY ทีละชั้น`);
  if (!model.members.length && !model.shells?.length) issue('โมเดลไม่มีชิ้นส่วนสำหรับวิเคราะห์');
  if (nodes.size !== model.nodes.length) issue('พบรหัสจุดต่อซ้ำ');
  const memberIds = new Set<string>();
  const lengths = new Map<string, number>();
  const graph = new Map<string, string[]>();
  const connect = (i: string, j: string) => {
    const neighbors = graph.get(i);
    if (neighbors) neighbors.push(j);
    else graph.set(i, [j]);
  };
  for (const member of model.members) {
    if (memberIds.has(member.id)) issue(`${member.id}: รหัสชิ้นส่วนซ้ำ`, { member: member.id });
    memberIds.add(member.id);
    const i = nodes.get(member.i), j = nodes.get(member.j);
    if (!i || !j) issue(`${member.id}: ไม่พบจุดปลาย`, { member: member.id });
    else if (Math.hypot(j.x - i.x, j.y - i.y, j.z - i.z) < 1e-8) issue(`${member.id}: ความยาวเป็นศูนย์`, { member: member.id });
    else {
      connect(member.i, member.j); connect(member.j, member.i);
      const [a, b] = memberEnds(i, j, member.offset);
      lengths.set(member.id, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    }
    if (!sections.has(member.section) || !materials.has(member.material)) issue(`${member.id}: ไม่พบหน้าตัดหรือวัสดุ`, { member: member.id });
  }
  const shellIds = new Set<string>();
  const soilAnchors = new Set<string>();
  if (model.shells?.length && model.analysis && model.analysis.dim !== '3D') issue('แผง Shell ใช้การวิเคราะห์โครง 3D');
  for (const shell of model.shells ?? []) {
    const target = { node: shell.nodes?.[0] };
    if (shellIds.has(shell.id)) issue(`Shell ${shell.id}: รหัสซ้ำ`, target);
    shellIds.add(shell.id);
    if (!Array.isArray(shell.nodes) || shell.nodes.length !== 4 || new Set(shell.nodes).size !== 4 || shell.nodes.some((id) => !nodes.has(id))) {
      issue(`Shell ${shell.id}: ตรวจจุดต่อทั้งสี่`, target);
      continue;
    }
    if (!materials.has(shell.material) || !(shell.thickness > 0) || !Number.isFinite(shell.thickness)) issue(`Shell ${shell.id}: ตรวจวัสดุและความหนา`, target);
    for (let i = 0; i < 4; i++) {
      const a = shell.nodes[i], b = shell.nodes[(i + 1) % 4];
      connect(a, b); connect(b, a);
    }
    if ((shell.winkler ?? 0) > 0) for (const id of shell.nodes) soilAnchors.add(id);
  }
  const groups = new Set<string>();
  for (const diaphragm of model.diaphragms ?? []) {
    const joints = [...new Set(diaphragm.nodes)];
    for (const id of joints) {
      if (!nodes.has(id)) issue(`${diaphragm.id}: ไม่พบจุดต่อ ${id}`);
      if (groups.has(id)) issue(`${id}: อยู่ใน diaphragm มากกว่าหนึ่งกลุ่ม`);
      groups.add(id);
    }
    const active = joints.filter((id) => graph.has(id));
    for (const id of active.slice(1)) { connect(active[0], id); connect(id, active[0]); }
  }
  const dim = model.analysis?.dim;
  const activeDofs = dim === 'XY' ? [2, 3, 4] : dim === 'XZ' ? [0, 2, 4] : [0, 1, 2, 3, 4, 5];
  const anchors = new Set(model.supports.filter((support) => activeDofs.some((dof) => support.fix[dof] || (support.spring?.[dof] ?? 0) > 0)).map((support) => support.node));
  for (const id of soilAnchors) anchors.add(id);
  for (const support of model.supports) {
    if (!nodes.has(support.node)) issue(`จุดรองรับ ${support.node}: ไม่พบจุดต่อ`);
    if (!support.spring) continue;
    if (!Array.isArray(support.spring) || support.spring.length !== 6 || support.spring.some((k) => !Number.isFinite(k) || k < 0)) {
      issue(`สปริง ${support.node}: ตรวจค่าความแข็งทั้ง 6 ทิศ`, { node: support.node });
    } else if (!graph.has(support.node) && support.spring.some((k) => k > 0)) {
      issue(`สปริง ${support.node}: จุดต่อไม่เชื่อมกับชิ้นส่วน`, { node: support.node });
    }
  }
  const visited = new Set<string>();
  for (const id of graph.keys()) {
    if (visited.has(id)) continue;
    const queue = [id];
    visited.add(id);
    let anchored = false;
    for (const joint of queue) {
      anchored ||= anchors.has(joint);
      for (const next of graph.get(joint) ?? []) {
        if (!visited.has(next)) { visited.add(next); queue.push(next); }
      }
    }
    if (!anchored) issue(`กลุ่มโครงที่จุด ${id} ไม่มีจุดรองรับในระนาบที่วิเคราะห์ · ตรวจการต่อคาน–เสาและกำหนดจุดรองรับ`, { node: id });
  }

  const caseIds = new Set(model.cases.map((item) => item.id));
  for (const load of model.shellLoads ?? []) {
    if (!shellIds.has(load.shell) || !caseIds.has(load.case) || !Number.isFinite(load.pressure)) issue(`โหลด Shell ${load.shell} · ${load.case}: ตรวจแผงและกรณีโหลด`);
  }
  if (!caseIds.size) issue('กำหนด Load Case อย่างน้อยหนึ่งรายการ');
  if (caseIds.size !== model.cases.length) issue('พบรหัส Load Case ซ้ำ');
  for (const load of model.nodalLoads) {
    if (!graph.has(load.node)) issue(`${load.case}: โหลดที่ ${load.node} ไม่เชื่อมกับชิ้นส่วน`, { node: load.node });
    if (!caseIds.has(load.case)) issue(`${load.node}: ไม่พบ Load Case ${load.case}`);
  }
  const panelForces = new Map<string, Map<string, number>>();
  for (const load of model.memberLoads) {
    if (!memberIds.has(load.member) || !caseIds.has(load.case)) issue(`${load.member}: ตรวจชิ้นส่วนและ Load Case ${load.case} ของโหลดแผ่`, { member: load.member });
    if (!load.src || load.dir !== 'GZ') continue;
    const length = lengths.get(load.member) ?? 0;
    const force = -length * ((load.b ?? 1) - (load.a ?? 0)) * (load.w + (load.w2 ?? load.w)) / 2;
    const byCase = panelForces.get(load.src) ?? new Map<string, number>();
    byCase.set(load.case, (byCase.get(load.case) ?? 0) + force);
    panelForces.set(load.src, byCase);
  }
  for (const combination of model.combos) {
    const factors = Object.entries(combination.factors);
    if (!factors.length || factors.some(([id, factor]) => !caseIds.has(id) || !Number.isFinite(factor))) issue(`${combination.id}: ตรวจ Load Case และตัวคูณในชุดรวมน้ำหนัก`);
  }
  for (const { id, edges } of unsupportedSlabEdges(model)) {
    issue(`พื้น ${id}: ขอบรับโหลด ${edges.join(', ')} ไม่มีคานรองรับครบ`, { slab: id });
  }
  for (const panel of model.meta?.slabs ?? []) {
    if (!panel.cases || panel.type === 'cantilever' || panel.mesh) continue;
    const area = (panel.x1 - panel.x0) * (panel.y1 - panel.y0);
    const assignedCases = new Set([...Object.values(panel.cases), ...Object.keys(panel.extraLoads ?? {})]);
    for (const id of assignedCases) {
      if (!caseIds.has(id)) continue;
      const expected = slabLoadForCase(panel, id) * area;
      const actual = panelForces.get(panel.id)?.get(id) ?? 0;
      if (Math.abs(actual - expected) > Math.max(0.05, Math.abs(expected) * 0.01)) {
        issue(`พื้น ${panel.id}: โหลด ${id} ถ่ายลงคานไม่ครบ · ตรวจขอบรับโหลดแล้วใช้ค่าพื้นอีกครั้ง`, { slab: panel.id });
      }
    }
  }
  return [...new Map(errors.map((error) => [error.message, error])).values()];
}
