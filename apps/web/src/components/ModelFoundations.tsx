import { useState } from 'react';
import { foundationLoads, pileGroupAxialSprings, type FoundationAssignment, type LoadResult, type Model } from '@udomstr/solver';
import { fmt } from '../lib/format';

export default function ModelFoundations({ model, preferredNode, result, onApply }: {
  model: Model; preferredNode?: string; result: LoadResult | null;
  onApply: (node: string, value: FoundationAssignment | null) => void;
}) {
  const supports = model.supports.filter((support) => support.fix[2] || (support.spring?.[2] ?? 0) > 0);
  const [node, setNode] = useState(preferredNode && supports.some((item) => item.node === preferredNode) ? preferredNode : supports[0]?.node ?? '');
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [factor, setFactor] = useState('0');
  const saved = model.meta?.foundations?.find((cap) => cap.node === node);
  const values = saved ?? { count: 4, diameter: 0.3, spacing: 0.9, thickness: 0.6, pileLength: 10, pileAxialStiffness: 0 };
  const fields = [
    ['count', 'จำนวนเข็ม'], ['diameter', 'เส้นผ่านศูนย์กลางเข็ม (m)'], ['spacing', 'ระยะเข็ม (m)'],
    ['thickness', 'ความหนาฐาน (m)'], ['pileLength', 'ความยาวเข็มสำหรับแสดงโมเดล (m)'],
  ] as const;
  const inputs = Object.fromEntries(fields.map(([key]) => [key, Number(draft[key] ?? values[key])])) as Omit<FoundationAssignment, 'node'>;
  inputs.pileAxialStiffness = Number(draft.pileAxialStiffness ?? values.pileAxialStiffness ?? 0);
  const valid = node && Number.isInteger(inputs.count) && inputs.count >= 1 && inputs.count <= 9
    && fields.every(([key]) => Number.isFinite(inputs[key]) && inputs[key] > 0)
    && (inputs.count === 1 || inputs.spacing >= inputs.diameter)
    && Number.isFinite(inputs.pileAxialStiffness) && inputs.pileAxialStiffness >= 0;
  const group = valid && inputs.pileAxialStiffness > 0 ? pileGroupAxialSprings({ ...inputs, node }) : null;
  const reaction = saved ? result?.reactions[node] : undefined;
  const weightFactor = Number(factor);
  const loads = saved && reaction && factor.trim() && Number.isFinite(weightFactor) && weightFactor >= 0
    ? foundationLoads(saved, reaction, weightFactor) : null;
  return <>
    <p className="dim">ใช้แรงปฏิกิริยาของ Run 3D กับฐานแข็งและเข็มความแข็งเท่ากัน ความยาวเข็มใช้วาดภาพ จุดรองรับของโครงอาคารใช้ค่าที่กำหนดไว้ในโมเดล สูตรนี้กระจายเฉพาะแรงตามแนวเข็ม</p>
    <label className="field">จุดรองรับ <select className="input" aria-label="จุดรองรับฐานราก" value={node} onChange={(event) => { setNode(event.target.value); setDraft({}); }}>
      {supports.map((support) => <option key={support.node} value={support.node}>{support.node}{model.meta?.foundations?.some((cap) => cap.node === support.node) ? ' · มีฐาน' : ''}</option>)}
    </select></label>
    {fields.map(([key, label]) => <label className="field" key={key}>{label}<input className="input num" inputMode="decimal"
      value={draft[key] ?? values[key]} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} /></label>)}
    <label className="field">ความแข็งตามแนวแกนต่อเข็ม (kN/m)<input className="input num" type="number" min={0} step="any"
      value={draft.pileAxialStiffness ?? values.pileAxialStiffness ?? 0} onChange={(event) => setDraft({ ...draft, pileAxialStiffness: event.target.value })} /></label>
    {group ? <p className="num">Kz {fmt(group[2])} kN/m · KRx {fmt(group[3])} · KRy {fmt(group[4])} kN·m/rad</p> : <p className="dim">ค่า 0 ใช้จุดรองรับที่กำหนดไว้ในโมเดล</p>}
    <p className="dim">กลุ่มเข็มใช้ฐานแข็งและเข็มความแข็งเท่ากัน ค่าบวกใช้แทนจุดรองรับ UZ, RX และ RY ส่วน UX, UY และ RZ ใช้ค่าจุดรองรับเดิม</p>
    <div style={{ display: 'flex', gap: 8 }}>
      <button className="btn btn-primary" disabled={!valid} onClick={() => { onApply(node, { ...inputs, node }); setDraft({}); }}>บันทึกฐานและเข็ม</button>
      {saved && <button className="btn" onClick={() => { onApply(node, null); setDraft({}); }}>เอาฐานออก</button>}
    </div>
    {saved && !reaction && <p>กด Run 3D และเลือกกรณีหรือชุดโหลดเพื่อดูแรงลงเข็ม</p>}
    {reaction && <label className="field">ตัวคูณน้ำหนักฐานของกรณีที่เลือก (0 = ไม่เพิ่ม)<input className="input num" inputMode="decimal"
      value={factor} onChange={(event) => setFactor(event.target.value)} /></label>}
    {loads && reaction && <section>
      <h3>แรงที่เข้าฐาน · {result?.id}</h3>
      <p>ลงแนวดิ่ง {fmt(reaction[2])} kN · MX {fmt(-reaction[3])}, MY {fmt(-reaction[4])}, MZ {fmt(-reaction[5])} kN·m (แกน Global ที่หัวฐาน)</p>
      <p>แรงด้านข้าง FX {fmt(-reaction[0])} kN · FY {fmt(-reaction[1])} kN</p>
      <p>น้ำหนักฐาน {fmt(loads.weight)} kN · แรงรวมที่หัวเข็ม {fmt(loads.axial)} kN</p>
      <table className="table"><thead><tr><th>เข็ม</th><th>X (m)</th><th>Y (m)</th><th>kN</th><th>ตันแรง</th></tr></thead>
        <tbody>{loads.piles.map((pile, index) => <tr key={index}><td>P{index + 1}</td><td>{fmt(pile.x)}</td><td>{fmt(pile.y)}</td><td>{fmt(pile.force)}</td><td>{fmt(pile.force / 9.80665)}</td></tr>)}</tbody>
      </table>
      <p className="dim">บวก = แรงกด · ลบ = แรงยก · พิกัดเทียบจุดรองรับ</p>
      {loads.piles.some((pile) => pile.force < -1e-6) && <p className="warn">พบแรงยก ตรวจว่าระบบเข็มและจุดต่อรองรับแรงดึงได้</p>}
      {[loads.residualMx, loads.residualMy, loads.residualMz].some((value) => Math.abs(value) > 1e-6) && <p className="warn">
        โมเมนต์ที่แรงตามแนวเข็มรับไม่ได้ · MX {fmt(-loads.residualMx)}, MY {fmt(-loads.residualMy)}, MZ {fmt(-loads.residualMz)} kN·m
      </p>}
    </section>}
  </>;
}
