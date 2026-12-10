import { CFD_WALLS, cfdWindResultant, type CfdWindSummary } from '@udomstr/solver';
import { fmt } from '../lib/format';

export default function CfdPressures({ summary }: { summary: CfdWindSummary }) {
  const [fx, fy, fz] = cfdWindResultant(summary);
  return <>
    <p><strong>แรงลัพธ์บนอาคาร (kN)</strong> · Fx {fmt(fx, 1)} · Fy {fmt(fy, 1)} · Fz {fmt(fz, 1)}</p>
    <table className="table cfd-pressure-table">
      <caption>แรงดันเฉลี่ยภายนอก (kPa) · บวกคือดันเข้าผิว ลบคือดูด</caption>
      <thead><tr><th>ช่วงระดับ (m)</th>{CFD_WALLS.map((face) => <th className="r" key={face}>{face}</th>)}</tr></thead>
      <tbody>{[...summary.bands].reverse().map((band) => <tr key={band.top}>
        <td>{band.story} · {fmt(band.bottom, 1)} ถึง {fmt(band.top, 1)}</td>
        {CFD_WALLS.map((face) => <td className="r num" key={face}>{fmt(band.pressures[face], 3)}</td>)}
      </tr>)}</tbody>
    </table>
    <p>ผิวหลังคาราบ {fmt(summary.roofPressure, 3)} kPa · ตาข่าย {summary.mesh.join(' × ')} ช่อง · อาคารบังหน้าตัดโดเมน {fmt(100 * summary.bodyCells[1] * summary.bodyCells[2] / (summary.mesh[1] * summary.mesh[2]), 1)}%</p>
  </>;
}
