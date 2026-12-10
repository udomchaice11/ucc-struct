import { stairLoads, type Op } from '@udomstr/solver';
import { fmt } from '../lib/format';

/** Fixed / Pinned / Roller / custom name of a restraint set. */
export function supportName(f: readonly boolean[]): string {
  const k = f.map((v) => (v ? 1 : 0)).join('');
  if (k === '111111') return 'ยึดแน่น (Fixed)';
  if (k === '111000') return 'หมุด (Pinned)';
  if (k === '001000') return 'ลูกกลิ้ง (Roller)';
  return ['UX', 'UY', 'UZ', 'RX', 'RY', 'RZ'].filter((_, i) => f[i]).join(' ') || 'อิสระ';
}

/** One-line Thai description of a model edit. */
export function opText(o: Op): string {
  switch (o.op) {
    case 'assignFrameLoads': return `กำหนดโหลด ${o.case} ให้คาน ${o.members.length} ตัว`;
    case 'replicateStory': return `ทำซ้ำชั้น ${o.from} → ${o.to} m`;
    case 'diaphragm': return `${o.on ? 'กำหนด' : 'เอาออกจาก'} Diaphragm ${o.id} · ${o.nodes.length} จุด`;
    case 'cfdWind': return o.value ? `กำหนดแรงลม CFD ${o.direction} (${o.value.input.speed} m/s)` : `ลบแรงลม CFD ${o.direction}`;
    case 'foundation': return `กำหนดฐานราก ${o.node}`;
    case 'massSource': return 'กำหนด Mass Source';
    case 'ptLayout': return `กำหนดผัง PT ${o.slab}`;
    case 'assignFrameLoad': return `กำหนดโหลดคาน ${o.member} · ${o.case}`;
    case 'assignSlabLoad': return `กำหนดโหลดพื้น ${o.slab} · ${o.case}`;
    case 'memberName': return `ตั้งชื่อ ${o.member} เป็น ${o.name || 'ชื่อเดิม'}`;
    case 'loadCase': return `กำหนดกรณีโหลด ${o.value.id}`;
    case 'loadCombo': return `กำหนดชุดโหลด ${o.value.id}`;
    case 'divide': return `แบ่ง ${o.members.length} ชิ้นเป็น ${o.n} ส่วน: ${o.members.slice(0, 4).join(', ')}${o.members.length > 4 ? ' …' : ''}`;
    case 'merge': return `รวม ${o.a} + ${o.b}`;
    case 'release': return `${o.on ? 'ปลด' : 'ยกเลิกปลด'} ${o.dofs.join('/')} ปลาย ${o.end === 'both' ? 'i และ j' : o.end} · ${o.members.length} ชิ้น`;
    case 'sectionRef': return `กำหนดหน้าตัด ${o.section} · ${o.members.length} ชิ้น`;
    case 'section': return `เปลี่ยนหน้าตัด${o.flange ? 'ตัว T' : 'สี่เหลี่ยม'} ${Math.round(o.b * 100)}×${Math.round(o.h * 100)} cm · ${o.members.length} ชิ้น`;
    case 'columnOnBeam': return `เสาตั้งบนคาน ${o.member} ที่ ${fmt(o.at * 100, 0)}% ขนาด ${Math.round(o.b * 100)}×${Math.round(o.h * 100)} cm`;
    case 'upturn': return `${o.on ? 'ตั้งเป็น' : 'ยกเลิก'}คานหงาย · ${o.members.length} ชิ้น`;
    case 'group': return `กลุ่ม "${o.name}" · ${o.members.length} ชิ้น`;
    case 'delete': return `ลบ ${o.members.length} ชิ้น`;
    case 'stair': { const s = stairLoads(o); return `บันไดช่วง ${o.span} m บนคาน ${o.members.length} ตัว · DL ${fmt(s.dl, 2)} kN/m² LL ${o.ll} kN/m² → ${fmt(s.wD, 2)} + ${fmt(s.wL, 2)} kN/m`; }
    case 'drop': return o.dz ? `ลดระดับคาน ${fmt(o.dz * 100, 0)} cm · ${o.members.length} ชิ้น` : `ยกเลิกลดระดับคาน · ${o.members.length} ชิ้น`;
    case 'color': return o.color ? `ตั้งสี ${o.color} · ${o.members.length} ชิ้น` : `ล้างสี · ${o.members.length} ชิ้น`;
    case 'designGroup': return o.members.length ? `กลุ่มออกแบบ ${o.name} · ${o.members.length} ชิ้น` : `ลบกลุ่มออกแบบ ${o.name}`;
    case 'addMember': return `วาด${o.kind === 'column' ? 'เสา' : 'คาน'} ${Math.round(o.size[0] * 100)}×${Math.round(o.size[1] * 100)} cm จาก (${o.p1.map((v) => fmt(v, 2)).join(', ')}) ถึง (${o.p2.map((v) => fmt(v, 2)).join(', ')})`;
    case 'lineLoad': return `น้ำหนักแผ่ ${fmt(-o.w, 2)} kN/m (${o.case}) · ${o.members.length} ชิ้น`;
    case 'support': return o.fix ? `จุดรองรับ ${supportName(o.fix)} · ${o.nodes.length} จุด` : `ลบจุดรองรับ · ${o.nodes.length} จุด`;
    case 'jointSpring': return `${o.stiffness.some((k) => k > 0) ? 'กำหนด' : 'ลบ'}สปริง · ${o.nodes.length} จุด`;
    case 'slab': return `พื้น${o.type === 'two-way' ? 'สองทาง' : 'ทางเดียว'} ${Math.round(o.t * 100)} cm (${fmt(o.x1 - o.x0, 2)}×${fmt(o.y1 - o.y0, 2)} m) SDL ${o.sdl} LL ${o.ll} kN/m²`;
    case 'slabDelete': return `ลบพื้น ${o.ids.join(', ')}`;
    case 'slabMesh': return o.mesh ? `Shell mesh ${o.mesh.size} m · ${o.ids.length} แผง` : `ถอด Shell mesh · ${o.ids.length} แผง`;
    case 'shellWall': return o.wall ? `ผนัง Shell ${o.id}` : `ลบผนัง Shell ${o.id}`;
  }
}
