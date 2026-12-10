import type { Model } from '@udomstr/solver';

export function checkModel(model: Model): string[] {
  const errors: string[] = [...(model.meta?.ptErrors ?? [])];
  if (model.meta?.lateral?.seismicInputError) errors.push(model.meta.lateral.seismicInputError);
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  const sections = new Set(model.sections.map((section) => section.id));
  const materials = new Set(model.materials.map((material) => material.id));
  if (!model.members.length) errors.push('โมเดลไม่มีชิ้นส่วนสำหรับวิเคราะห์');
  if (nodes.size !== model.nodes.length) errors.push('พบรหัสจุดต่อซ้ำ');
  const memberIds = new Set<string>();
  for (const member of model.members) {
    if (memberIds.has(member.id)) errors.push(`${member.id}: รหัสชิ้นส่วนซ้ำ`);
    memberIds.add(member.id);
    const i = nodes.get(member.i), j = nodes.get(member.j);
    if (!i || !j) errors.push(`${member.id}: ไม่พบจุดปลาย`);
    else if (Math.hypot(j.x - i.x, j.y - i.y, j.z - i.z) < 1e-8) errors.push(`${member.id}: ความยาวเป็นศูนย์`);
    if (!sections.has(member.section) || !materials.has(member.material)) errors.push(`${member.id}: ไม่พบหน้าตัดหรือวัสดุ`);
  }
  const groups = new Set<string>();
  for (const diaphragm of model.diaphragms ?? []) {
    for (const id of new Set(diaphragm.nodes)) {
      if (groups.has(id)) errors.push(`${id}: อยู่ใน diaphragm มากกว่าหนึ่งกลุ่ม`);
      groups.add(id);
    }
  }
  return errors;
}
