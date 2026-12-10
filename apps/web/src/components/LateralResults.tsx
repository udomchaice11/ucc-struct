import type { Model } from '@udomstr/solver';
import { fmt } from '../lib/format';
import CfdPressures from './CfdPressures';

export const lateralCaseIds = ['WX', 'WY', 'EX', 'EY'] as const;
export type LateralCaseId = string;

export default function LateralResults({ model, caseId, onCase }: { model: Model; caseId: LateralCaseId; onCase: (id: LateralCaseId) => void }) {
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  const totals = new Map<number, { x: number; y: number; z: number; n: number }>();
  for (const load of model.nodalLoads) {
    const node = nodes.get(load.node);
    if (load.case !== caseId || !node) continue;
    const row = totals.get(node.z) ?? { x: 0, y: 0, z: 0, n: 0 };
    row.x += load.F[0];
    row.y += load.F[1];
    row.z += load.F[2];
    row.n++;
    totals.set(node.z, row);
  }
  const lateral = model.meta?.lateral;
  const cfd = model.meta?.cfdWind?.[caseId];
  const wind = (caseId === 'WX' || caseId === 'WY') ? lateral?.wind : undefined;
  const seismic = caseId.startsWith('E') ? lateral?.seismic : undefined;
  const denominator = seismic?.levels.reduce((sum, row) => sum + row.W * row.z ** seismic.k, 0);
  const options = [...new Set([...lateralCaseIds, ...model.cases.filter((item) => item.kind === 'wind' || item.kind === 'seismic').map((item) => item.id)])];
  return <>
    <label className="field">กรณีโหลด <select aria-label="กรณีโหลดด้านข้าง" className="input" value={caseId} onChange={(e) => onCase(e.target.value as LateralCaseId)}>
      {options.map((id) => <option key={id} value={id}>{id} · {model.cases.find((item) => item.id === id)?.name ?? 'ไม่มีกรณีนี้'}</option>)}
    </select></label>
    {wind && <>
      <p>ที่มา {({ ministerial: 'กฎกระทรวง พ.ศ. 2566 ข้อ 17', dpt1311: 'มยผ. 1311-50 วิธีสถิต', facade: 'แรงดันที่ผู้ใช้กำหนด · ด้านรับลม', diaphragm: 'แรงดันที่ผู้ใช้กำหนด · กระจายที่ระดับพื้น' } as Record<string, string>)[wind.method] ?? wind.method}</p>
      <p className="num">F = p × พื้นที่รับลมของชั้น</p>
      {wind.method === 'dpt1311' && <p>p มาจาก Iw × q × Ce × Cg × Cp โดยรวมด้านรับลมและด้านหลังอาคาร</p>}
    </>}
    {seismic && <>
      <p>ที่มา {seismic.method === 'thai' ? `มยผ. 1301/1302-61${seismic.standardRevision ? ' ฉบับปรับปรุงครั้งที่ 1' : ''} · วิธีแรงสถิตเทียบเท่า` : 'ค่า Cs และ k ที่ผู้ใช้กำหนด'}</p>
      {seismic.basinZone && <p>แอ่งกรุงเทพฯ โซน {seismic.basinZone} · ความหน่วง {seismic.basinDamping}% · ตาราง {seismic.basinDamping === 2.5 ? '1.4-4' : '1.4-5'}</p>}
      {seismic.spectralOverride && <p>ใช้ค่า SDS/SD1 ที่ผู้ใช้ระบุและรูป 1.4-1 หรือ 1.4-2 สำหรับอาคารนอกแอ่งกรุงเทพฯ</p>}
      {seismic.Ss != null && <p className="num">Ss {fmt(seismic.Ss, 3)} g · S1 {fmt(seismic.S1 ?? NaN, 3)} g · ชั้นดิน {seismic.site}</p>}
      {seismic.SDS != null && <p className="num">SDS {fmt(seismic.SDS, 3)} g · SD1 {fmt(seismic.SD1 ?? NaN, 3)} g · T {fmt(seismic.T ?? NaN, 2)} s · Sa {fmt(seismic.Sa ?? NaN, 3)} g · R {seismic.R} · Ie {seismic.Ie}</p>}
      <p className="num">V = Cs × W = {fmt(seismic.Cs, 4)} × {fmt(seismic.W, 2)} = {fmt(seismic.V, 2)} kN</p>
      <p className="num">Fᵢ = V × Wᵢhᵢᵏ / Σ(Wⱼhⱼᵏ) · k = {fmt(seismic.k, 2)} · Σ = {fmt(denominator ?? NaN, 2)}</p>
    </>}
    {cfd && <>
      <p>ที่มา CFD 3 มิติ · ลมพัดไปทาง {cfd.summary.input.direction} ที่ {fmt(cfd.summary.input.speed, 1)} m/s</p>
      {cfd.stale ? <p className="warn">กรอบหรือระดับชั้นเปลี่ยนแล้ว คำนวณ CFD ใหม่ก่อนใช้แรง</p> : <CfdPressures summary={cfd.summary} />}
    </>}
    {!wind && !seismic && !cfd && totals.size > 0 && <p>แรงที่ระบุในโมเดล · ไม่มีตัวแปรวิธีสถิตเทียบเท่าในข้อมูลต้นทาง</p>}
    {totals.size === 0 ? <p>ไม่มีแรงที่จุดต่อสำหรับกรณีนี้</p> : <table className="table">
      <thead><tr><th>ชั้น / ระดับ (m)</th>{wind && <th>p (kPa)</th>}{wind && <th>พื้นที่ (m²)</th>}{wind?.method === 'dpt1311' && <th>q / รับลม / ด้านหลัง (kPa)</th>}{seismic && <th>Wᵢ (kN)</th>}<th>FX (kN)</th><th>FY (kN)</th>{cfd && <th>FZ (kN)</th>}<th>รายการแรง</th></tr></thead>
      <tbody>{[...totals].sort(([a], [b]) => b - a).map(([z, row]) => {
        const w = wind?.levels.find((item) => item.z === z);
        const pressure = caseId === 'WX' ? w?.px : w?.py;
        const area = caseId === 'WX' ? w?.areaX : w?.areaY;
        return <tr key={z}><td>{model.meta?.stories?.find((item) => item.z === z)?.name ?? '–'} · {fmt(z)}</td>
          {wind && <td>{fmt(pressure ?? NaN)}</td>}{wind && <td>{fmt(area ?? NaN)}</td>}
          {wind?.method === 'dpt1311' && <td>{[w?.q, w?.windward, w?.leeward].map((value) => fmt(value ?? NaN, 3)).join(' / ')}</td>}
          {seismic && <td>{fmt(seismic.levels.find((item) => item.z === z)?.W ?? NaN)}</td>}
          <td>{fmt(row.x)}</td><td>{fmt(row.y)}</td>{cfd && <td>{fmt(row.z)}</td>}<td>{row.n}</td></tr>;
      })}</tbody>
    </table>}
  </>;
}
