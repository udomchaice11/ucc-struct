// Ministerial Regulation B.E. 2564, clauses 3, 4 and 6 (Government Gazette 138/16 A).
const zoneProvinces = {
  1: 'กระบี่ ชุมพร ตรัง นครพนม นครศรีธรรมราช บึงกาฬ ประจวบคีรีขันธ์ พิษณุโลก เพชรบุรี เลย สงขลา สตูล สุราษฎร์ธานี หนองคาย'.split(' '),
  2: 'กรุงเทพมหานคร กำแพงเพชร ชัยนาท นครปฐม นครสวรรค์ นนทบุรี ปทุมธานี พระนครศรีอยุธยา พังงา ภูเก็ต ระนอง ราชบุรี สมุทรปราการ สมุทรสงคราม สมุทรสาคร สุพรรณบุรี อุทัยธานี'.split(' '),
  3: 'กาญจนบุรี เชียงราย เชียงใหม่ ตาก น่าน พะเยา แพร่ แม่ฮ่องสอน ลำปาง ลำพูน สุโขทัย อุตรดิตถ์'.split(' '),
};
type Zone = keyof typeof zoneProvinces;
export const SEISMIC_REGULATION_PROVINCES = Object.entries(zoneProvinces).flatMap(([zone, provinces]) =>
  provinces.map((province) => ({ province, zone: Number(zone) as Zone })),
).sort((a, b) => a.province.localeCompare(b.province, 'th'));

const always = { 1: 0, 3: 0 };
export const SEISMIC_BUILDING_USES = {
  emergency: { name: 'อาคารจำเป็นหลังเหตุแผ่นดินไหว เช่น โรงพยาบาลรับผู้ป่วยค้างคืน สถานีดับเพลิง', area: always },
  hazardous: { name: 'คลังเก็บวัตถุอันตรายตามข้อ 4', area: always },
  assembly: { name: 'โรงมหรสพ หอประชุม ศาสนสถาน สนามกีฬา อัฒจันทร์ สถานีขนส่ง สถานบริการ หรือท่าจอดเรือ', area: { 1: 600 } },
  education: { name: 'หอศิลป์ พิพิธภัณฑสถาน หรือสถานศึกษา', area: { 1: 1000 } },
  library: { name: 'หอสมุด', area: { 1: 2000 } },
  retail: { name: 'ตลาด ห้างสรรพสินค้า หรือศูนย์การค้า', area: { 1: 1500 } },
  lodging: { name: 'โรงแรม อาคารอยู่อาศัยรวม อาคารชุด หรือหอพัก', area: { 1: 4000 } },
  parking: { name: 'อาคารจอดรถ', area: { 1: 4000 } },
  care: { name: 'สถานรับเลี้ยงเด็กอ่อนหรือสถานดูแลและสงเคราะห์ผู้สูงอายุ', area: { 1: 300, 3: 0 } },
  prison: { name: 'เรือนจำตามกฎหมายว่าด้วยราชทัณฑ์', area: always },
  extraLarge: { name: 'อาคารขนาดใหญ่พิเศษตามกฎหมาย', area: always },
  government: { name: 'อาคารที่ทำการของส่วนราชการ รัฐวิสาหกิจ หรือหน่วยงานของรัฐ', area: always },
  public: { name: 'อาคารสาธารณะตามกฎหมาย', area: { 3: 0 } },
  landDevelopment: { name: 'อาคารอยู่อาศัยหรืออาคารพาณิชย์ตามกฎหมายว่าด้วยการจัดสรรที่ดิน', area: { 3: 0 } },
  other: { name: 'อาคารประเภทอื่น', area: {} },
} satisfies Record<string, { name: string; area: Partial<Record<1 | 3, number>> }>;

export type SeismicBuildingUse = keyof typeof SEISMIC_BUILDING_USES;
export interface SeismicRegulationInput {
  province?: string;
  height?: number;
  stories?: number;
  area?: number;
  uses?: SeismicBuildingUse[];
  permit?: 'new' | 'transition';
}

export function seismicRegulation(input: SeismicRegulationInput = {}) {
  const zone = SEISMIC_REGULATION_PROVINCES.find(({ province }) => province === input.province)?.zone
    ?? (input.province === 'other' ? 0 : undefined);
  const reasons: string[] = [];
  const missing: string[] = [];
  if (zone === undefined) missing.push('จังหวัด');
  if (zone) {
    const height = zone === 3 ? 10 : 15;
    const stories = zone === 3 ? 3 : 5;
    const validHeight = input.height !== undefined && Number.isFinite(input.height) && input.height > 0;
    const validStories = input.stories !== undefined && Number.isInteger(input.stories) && input.stories > 0;
    if (validHeight && input.height! >= height) reasons.push(`ความสูงตั้งแต่ ${height} ม.`);
    if (validStories && input.stories! >= stories) reasons.push(`จำนวนชั้นตั้งแต่ ${stories} ชั้น`);
    if (!validHeight) missing.push('ความสูงตามกฎหมาย');
    if (!validStories) missing.push('จำนวนชั้น');

    const uses = (input.uses ?? []).filter((use) => Object.hasOwn(SEISMIC_BUILDING_USES, use));
    if (!uses.length) missing.push('ประเภทการใช้อาคาร');
    for (const use of uses) {
      const rule: { name: string; area: Partial<Record<1 | 3, number>> } = SEISMIC_BUILDING_USES[use];
      const threshold = rule.area[zone === 3 ? 3 : 1];
      if (threshold === undefined) continue;
      if (threshold === 0) reasons.push(rule.name);
      else if (input.area === undefined || !Number.isFinite(input.area) || input.area <= 0) {
        if (!missing.includes('พื้นที่อาคารรวม')) missing.push('พื้นที่อาคารรวม');
      } else if (input.area >= threshold) reasons.push(`${rule.name} พื้นที่ตั้งแต่ ${threshold.toLocaleString('en-US')} ตร.ม.`);
    }
  }

  const scope = reasons.length ? 'in-scope' : missing.length ? 'pending' : 'outside';
  return { zone, scope, reasons, missing, needsForce: scope === 'in-scope' && (zone === 2 || zone === 3), needsDetailing: scope === 'in-scope' };
}
