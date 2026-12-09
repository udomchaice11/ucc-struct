export { readS2K, writeS2K, parseTables } from './s2k';
export { readE2K, writeE2K } from './e2k';
export { readMGT, writeMGT } from './mgt';
export { readDXF, writeDXF, writePlanDXF } from './dxf';
export { readIFC, writeIFC } from './ifc';
export { writeDAE, memberBox } from './dae';
export { nodesCSV, membersCSV, reactionsCSV, forcesCSV, designCSV, readMembersCSV, MEMBERS_TEMPLATE } from './csv';
export type { ImportResult } from './common';
import type { ImportResult } from './common';
import { readS2K } from './s2k';
import { readE2K } from './e2k';
import { readMGT } from './mgt';
import { readDXF } from './dxf';
import { readIFC } from './ifc';
import { readMembersCSV } from './csv';

/** Picks a reader from the file extension (and content for ambiguous cases). */
export function importModel(fileName: string, text: string): ImportResult {
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  if (['s2k', '$2k', 'b2k', '$br', 'f2k', '$sf'].includes(ext) || /TABLE:\s*"/i.test(text.slice(0, 5000))) return readS2K(text, fileName);
  if (ext === 'e2k' || ext === '$et' || /\$ STORIES/i.test(text.slice(0, 20000))) return readE2K(text, fileName);
  if (ext === 'mgt' || ext === 'mct' || /^\s*\*NODE/im.test(text.slice(0, 50000))) return readMGT(text, fileName);
  if (ext === 'ifc' || text.startsWith('ISO-10303-21')) return readIFC(text, fileName);
  if (ext === 'dxf' || /^\s*0\s*\r?\n\s*SECTION/.test(text)) return readDXF(text, fileName);
  if (ext === 'csv' || ext === 'txt' || ext === 'tsv') return readMembersCSV(text, fileName);
  if (ext === 'skp') throw new Error('ไฟล์ SketchUp (.skp) เป็นรูปแบบปิด เบราว์เซอร์อ่านไม่ได้ ให้ export จาก SketchUp เป็น .dxf (เส้นแกน) หรือ .ifc ก่อน');
  if (ext === 'dwg') throw new Error('ไฟล์ .dwg เป็นรูปแบบปิด ให้บันทึกจาก AutoCAD เป็น .dxf ก่อน');
  throw new Error(`ยังไม่รองรับไฟล์ .${ext}`);
}
