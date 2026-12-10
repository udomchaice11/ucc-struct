import { useMemo } from 'react';
import { DPT_DRIFT_SYSTEMS, dptInputForBuilding, dptSeismicReview, type AnalysisResult, type BuildingParams, type Model } from '@udomstr/solver';
import { fmt } from '../lib/format';
import { UNIT_SYS, type UnitSys } from '../lib/units';
import { dptSeismicStandard } from './SeismicRegulation';

export default function DptChecks({ model, analysis, seismic, units = 'kN' }: {
  model: Model; analysis: AnalysisResult; seismic: BuildingParams['seismic']; units?: UnitSys;
}) {
  const U = UNIT_SYS[units];
  const review = useMemo(() => seismic.method === 'thai'
    ? dptSeismicReview(model, analysis, dptInputForBuilding(seismic), seismic.driftSystem ?? 'other') : null,
  [model, analysis, seismic]);
  if (!review) return <p>เลือก มยผ. 1301/1302-61 ในการตั้งค่าแผ่นดินไหวของโครงการ</p>;
  const { drift, stability, system, limit, importance } = review;
  return <>
    <h3>Drift จาก Response Spectrum</h3>
    <p>มยผ. 1301/1302-61 ฉบับปรับปรุงครั้งที่ 1 · ตาราง 2.11-1 และข้อ 4.2.2 · I = {importance}</p>
    <p>{DPT_DRIFT_SYSTEMS[system]} · {limit === Infinity ? 'ใช้หมายเหตุ 2 และตรวจระยะห่างตามข้อ 2.11.3'
      : limit !== null ? `Δa = ${fmt(limit * 100, 2)}% × ความสูงชั้น` : 'ตรวจข้อมูลประเภทความสำคัญและจำนวนชั้น'}</p>
    {drift.length > 0 && <table className="table" aria-label="ตรวจ Drift ตาม มยผ.">
      <thead><tr><th>ทิศ / ชั้น</th><th>กรณีคุม</th><th>h (m)</th><th>Δ (mm)</th><th>Δa (mm)</th><th>ผลเทียบเกณฑ์</th></tr></thead>
      <tbody>{drift.map((row) => <tr key={`${row.axis}/${row.name}`}>
        <th scope="row">{row.axis} · {row.name}</th><td>{row.scenario ?? '–'}</td><td>{fmt(row.height, 2)}</td>
        <td>{row.drift === undefined ? '–' : fmt(row.drift * 1000, 2)}</td>
        <td>{row.allowed === undefined ? '–' : fmt(row.allowed * 1000, 2)}</td>
        <td className={row.status === 'exceeds' ? 'err' : row.status === 'review' ? 'warn' : undefined}>
          {row.status === 'exceeds' ? 'เกินเกณฑ์' : row.status === 'exempt' ? 'ตามหมายเหตุ 2' : row.status === 'review' ? 'ต้องตรวจเพิ่ม' : 'อยู่ในเกณฑ์'}
        </td>
      </tr>)}</tbody>
    </table>}
    {review.messages.map((message) => <p key={message} className="dim">{message}</p>)}
    <h3>สัมประสิทธิ์เสถียรภาพ θ จากแรงสถิตเทียบเท่า</h3>
    <p>ข้อ 3.7, 3.8 และ 4.2.6 · Δ = |δe,บน − δe,ล่าง| × Cd/I · θ = PxΔ / (Vx h Cd) · θmax = min(0.25, 0.5/Cd) ใช้ β = 1</p>
    {stability.rows.length > 0 && <table className="table" aria-label="ตรวจสัมประสิทธิ์เสถียรภาพตาม มยผ.">
      <thead><tr><th>กรณี / ชั้น</th><th>Px ({U.F})</th><th>Vx ({U.F})</th><th>Δ (mm)</th><th>h (m)</th><th>Cd</th><th>θ / θmax</th><th>ผลเทียบเกณฑ์</th></tr></thead>
      <tbody>{stability.rows.map((row) => <tr key={`${row.axis}/${row.name}`}>
        <th scope="row">E{row.axis} · {row.name}</th><td>{fmt(row.P * U.f, U.d)}</td><td>{fmt(row.V * U.f, U.d)}</td>
        <td title={`Δe ${fmt(row.elasticDrift * 1000, 3)} mm × Cd/I = ${row.Cd}/${row.importance}`}>{fmt(row.drift * 1000, 3)}</td>
        <td>{fmt(row.height, 2)}</td><td>{fmt(row.Cd, 2)}</td><td>{fmt(row.check.theta, 4)} / {fmt(row.check.limit, 4)}</td>
        <td className={row.check.status === 'exceeds' ? 'err' : row.check.status === 'include-p-delta' ? 'warn' : undefined}>
          {row.check.status === 'exceeds' ? 'เกินขีดเสถียรภาพ' : row.check.status === 'include-p-delta'
            ? `ต้องรวม P‑Δ · ตัวคูณโดยประมาณ ${fmt(row.check.amplification, 3)}` : 'θ ≤ 0.1'}
        </td>
      </tr>)}</tbody>
    </table>}
    {stability.messages.map((message) => <p key={message} className="dim">{message}</p>)}
    <p><a href={dptSeismicStandard} target="_blank" rel="noreferrer">มยผ. 1301/1302-61 ฉบับปรับปรุงครั้งที่ 1</a></p>
  </>;
}
