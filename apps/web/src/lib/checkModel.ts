import { memberEnds, slabLoadForCase, unsupportedSlabEdges, type Model } from '@udomstr/solver';
import { MAX_NODES } from './modelSize';

export function checkModel(model: Model): string[] {
  const errors: string[] = [...(model.meta?.ptErrors ?? [])];
  for (const [id, item] of Object.entries(model.meta?.cfdWind ?? {})) {
    if (item.stale) errors.push(`${id}: คำนวณ CFD ใหม่ให้ตรงกับกรอบอาคารและระดับชั้นก่อน Run`);
  }
  if (model.meta?.lateral?.seismicInputError) errors.push(model.meta.lateral.seismicInputError);
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  const sections = new Set(model.sections.map((section) => section.id));
  const materials = new Set(model.materials.map((material) => material.id));
  if (nodes.size > MAX_NODES) errors.push(`โมเดลเกิน ${MAX_NODES.toLocaleString()} จุดต่อ · ลองเลือกวิเคราะห์ XY ทีละชั้น`);
  if (!model.members.length) errors.push('โมเดลไม่มีชิ้นส่วนสำหรับวิเคราะห์');
  if (nodes.size !== model.nodes.length) errors.push('พบรหัสจุดต่อซ้ำ');
  const memberIds = new Set<string>();
  const lengths = new Map<string, number>();
  const graph = new Map<string, string[]>();
  const connect = (i: string, j: string) => {
    const neighbors = graph.get(i);
    if (neighbors) neighbors.push(j);
    else graph.set(i, [j]);
  };
  for (const member of model.members) {
    if (memberIds.has(member.id)) errors.push(`${member.id}: รหัสชิ้นส่วนซ้ำ`);
    memberIds.add(member.id);
    const i = nodes.get(member.i), j = nodes.get(member.j);
    if (!i || !j) errors.push(`${member.id}: ไม่พบจุดปลาย`);
    else if (Math.hypot(j.x - i.x, j.y - i.y, j.z - i.z) < 1e-8) errors.push(`${member.id}: ความยาวเป็นศูนย์`);
    else {
      connect(member.i, member.j); connect(member.j, member.i);
      const [a, b] = memberEnds(i, j, member.offset);
      lengths.set(member.id, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    }
    if (!sections.has(member.section) || !materials.has(member.material)) errors.push(`${member.id}: ไม่พบหน้าตัดหรือวัสดุ`);
  }
  const groups = new Set<string>();
  for (const diaphragm of model.diaphragms ?? []) {
    const joints = [...new Set(diaphragm.nodes)];
    for (const id of joints) {
      if (!nodes.has(id)) errors.push(`${diaphragm.id}: ไม่พบจุดต่อ ${id}`);
      if (groups.has(id)) errors.push(`${id}: อยู่ใน diaphragm มากกว่าหนึ่งกลุ่ม`);
      groups.add(id);
    }
    const active = joints.filter((id) => graph.has(id));
    for (const id of active.slice(1)) { connect(active[0], id); connect(id, active[0]); }
  }
  const dim = model.analysis?.dim;
  const activeDofs = dim === 'XY' ? [2, 3, 4] : dim === 'XZ' ? [0, 2, 4] : [0, 1, 2, 3, 4, 5];
  const anchors = new Set(model.supports.filter((support) => activeDofs.some((dof) => support.fix[dof])).map((support) => support.node));
  for (const support of model.supports) if (!nodes.has(support.node)) errors.push(`จุดรองรับ ${support.node}: ไม่พบจุดต่อ`);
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
    if (!anchored) errors.push(`กลุ่มโครงที่จุด ${id} ไม่มีจุดรองรับในระนาบที่วิเคราะห์ · ตรวจการต่อคาน–เสาและกำหนดจุดรองรับ`);
  }

  const caseIds = new Set(model.cases.map((item) => item.id));
  if (!caseIds.size) errors.push('กำหนด Load Case อย่างน้อยหนึ่งรายการ');
  if (caseIds.size !== model.cases.length) errors.push('พบรหัส Load Case ซ้ำ');
  for (const load of model.nodalLoads) {
    if (!graph.has(load.node)) errors.push(`${load.case}: โหลดที่ ${load.node} ไม่เชื่อมกับชิ้นส่วน`);
    if (!caseIds.has(load.case)) errors.push(`${load.node}: ไม่พบ Load Case ${load.case}`);
  }
  const panelForces = new Map<string, Map<string, number>>();
  for (const load of model.memberLoads) {
    if (!memberIds.has(load.member) || !caseIds.has(load.case)) errors.push(`${load.member}: ตรวจชิ้นส่วนและ Load Case ${load.case} ของโหลดแผ่`);
    if (!load.src || load.dir !== 'GZ') continue;
    const length = lengths.get(load.member) ?? 0;
    const force = -length * ((load.b ?? 1) - (load.a ?? 0)) * (load.w + (load.w2 ?? load.w)) / 2;
    const byCase = panelForces.get(load.src) ?? new Map<string, number>();
    byCase.set(load.case, (byCase.get(load.case) ?? 0) + force);
    panelForces.set(load.src, byCase);
  }
  for (const combination of model.combos) {
    const factors = Object.entries(combination.factors);
    if (!factors.length || factors.some(([id, factor]) => !caseIds.has(id) || !Number.isFinite(factor))) errors.push(`${combination.id}: ตรวจ Load Case และตัวคูณในชุดรวมน้ำหนัก`);
  }
  for (const { id, edges } of unsupportedSlabEdges(model)) {
    errors.push(`พื้น ${id}: ขอบรับโหลด ${edges.join(', ')} ไม่มีคานรองรับครบ`);
  }
  for (const panel of model.meta?.slabs ?? []) {
    if (!panel.cases || panel.type === 'cantilever') continue;
    const area = (panel.x1 - panel.x0) * (panel.y1 - panel.y0);
    const assignedCases = new Set([...Object.values(panel.cases), ...Object.keys(panel.extraLoads ?? {})]);
    for (const id of assignedCases) {
      if (!caseIds.has(id)) continue;
      const expected = slabLoadForCase(panel, id) * area;
      const actual = panelForces.get(panel.id)?.get(id) ?? 0;
      if (Math.abs(actual - expected) > Math.max(0.05, Math.abs(expected) * 0.01)) {
        errors.push(`พื้น ${panel.id}: โหลด ${id} ถ่ายลงคานไม่ครบ · ตรวจขอบรับโหลดแล้วใช้ค่าพื้นอีกครั้ง`);
      }
    }
  }
  return [...new Set(errors)];
}
