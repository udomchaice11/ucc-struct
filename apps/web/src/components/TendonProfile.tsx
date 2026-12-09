import { useEffect, useRef } from 'react';
import { validPtProfile, type PtProfilePoint } from '@udomstr/solver';
import { fmt } from '../lib/format';

function ProfilePreview({ profile, thickness, span }: { profile: PtProfilePoint[]; thickness: number; span: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    const left = 15, right = 345, top = 16, bottom = 94;
    context.clearRect(0, 0, 360, 110);
    context.fillStyle = '#f4f6fa';
    context.fillRect(left, top, right - left, bottom - top);
    context.strokeStyle = '#a5b2c2';
    context.strokeRect(left, top, right - left, bottom - top);
    if (!validPtProfile(profile, thickness)) return;
    const x = (point: PtProfilePoint) => left + point.station * (right - left);
    const y = (point: PtProfilePoint) => bottom - point.height / thickness * (bottom - top);
    context.strokeStyle = '#8a2863';
    context.lineWidth = 2;
    context.beginPath();
    profile.forEach((point, i) => i ? context.lineTo(x(point), y(point)) : context.moveTo(x(point), y(point)));
    context.stroke();
    context.fillStyle = '#8a2863';
    for (const point of profile) {
      context.beginPath();
      context.arc(x(point), y(point), 3.5, 0, Math.PI * 2);
      context.fill();
    }
  }, [profile, thickness]);
  return <figure style={{ margin: '8px 0' }}>
    <canvas ref={canvas} width={360} height={110} style={{ display: 'block', width: '100%', maxWidth: 480 }} aria-label="รูปด้านแนวลวดและขอบความหนาพื้น" role="img" />
    <figcaption className="dim">ช่วง {fmt(span)} m · พื้นหนา {fmt(thickness * 1000, 0)} mm · ขยายแนวดิ่งและแสดงเส้นตรงระหว่างจุด</figcaption>
  </figure>;
}

export default function TendonProfile({ axis, span, thickness, profile, onChange }: {
  axis: 'X' | 'Y'; span: number; thickness: number; profile?: PtProfilePoint[]; onChange: (points?: PtProfilePoint[]) => void;
}) {
  const update = (index: number, field: keyof PtProfilePoint, value: string) => onChange(profile?.map((point, i) => (
    i === index ? { ...point, [field]: value.trim() === '' ? NaN : Number(value) / (field === 'station' ? 100 : 1000) } : point
  )));
  if (!profile) return <button type="button" className="btn" onClick={() => onChange([
    { station: 0, height: thickness / 2 }, { station: 1, height: thickness / 2 },
  ])}>เพิ่ม Profile แนว {axis}</button>;
  const valid = validPtProfile(profile, thickness);
  const insert = () => {
    const index = profile.reduce((best, point, i) => i > 0 && point.station - profile[i - 1].station > profile[best].station - profile[best - 1].station ? i : best, 1);
    const a = profile[index - 1], b = profile[index];
    onChange([...profile.slice(0, index), { station: (a.station + b.station) / 2, height: (a.height + b.height) / 2 }, ...profile.slice(index)]);
  };
  return <>
    <ProfilePreview profile={profile} thickness={thickness} span={span} />
    <p className="dim">เริ่มจากขอบพิกัด {axis} ต่ำสุด ระดับวัดจากท้องพื้นหลักถึงศูนย์กลางลวด</p>
    <table className="table">
      <thead><tr><th>ตำแหน่ง (%)</th><th>ระยะ (m)</th><th>ระดับลวด (mm)</th><th /></tr></thead>
      <tbody>{profile.map((point, index) => <tr key={index}>
        <td><input className="input num" type="number" step="any" aria-label={`แนว ${axis} จุด ${index + 1} ตำแหน่ง`} value={Number.isFinite(point.station) ? +(point.station * 100).toFixed(6) : ''}
          disabled={index === 0 || index === profile.length - 1} onChange={(e) => update(index, 'station', e.target.value)} /></td>
        <td>{fmt(point.station * span)}</td>
        <td><input className="input num" type="number" step="any" aria-label={`แนว ${axis} จุด ${index + 1} ระดับลวด`} value={Number.isFinite(point.height) ? +(point.height * 1000).toFixed(6) : ''} onChange={(e) => update(index, 'height', e.target.value)} /></td>
        <td>{index > 0 && index < profile.length - 1 && <button className="btn" type="button" aria-label={`ลบจุด ${index + 1} แนว ${axis}`} onClick={() => onChange(profile.filter((_, i) => i !== index))}>ลบ</button>}</td>
      </tr>)}</tbody>
    </table>
    {!valid && <p className="err" role="alert">ตำแหน่งต้องเรียงจาก 0% ถึง 100% ระดับศูนย์กลางลวดต้องอยู่ระหว่างท้องพื้นและผิวบน</p>}
    <div style={{ display: 'flex', gap: 8 }}>
      <button className="btn" type="button" disabled={!valid} onClick={insert}>เพิ่มจุดกลางช่วง</button>
      <button className="btn" type="button" onClick={() => onChange(undefined)}>ล้าง Profile แนว {axis}</button>
    </div>
  </>;
}
