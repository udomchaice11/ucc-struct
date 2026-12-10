import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CFD_WIND_DIRECTIONS, cfdWindCaseId, cfdWindGeometry, sameCfdWindGeometry,
  type CfdWindDirection, type CfdWindField, type CfdWindInput, type CfdWindSummary, type Model } from '@udomstr/solver';
import type { CfdWorkerReply } from '../lib/windCfd.worker';
import { fmt } from '../lib/format';
import { NumField, SelectField } from './Fields';
import CfdPressures from './CfdPressures';

function FlowSlice({ field, speed }: { field: CfdWindField; speed: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { width, height, building } = field;
    const scale = Math.min((canvas.width - 24) / width, (canvas.height - 24) / height);
    const left = (canvas.width - width * scale) / 2, top = (canvas.height - height * scale) / 2;
    ctx.fillStyle = '#f4f8fa';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const v = Math.min(1, field.speed[y * width + x] / (1.5 * speed));
      ctx.fillStyle = `rgb(${Math.round(31 + 210 * v)},${Math.round(74 + 101 * v)},${Math.round(128 - 49 * v)})`;
      ctx.fillRect(left + x * scale, top + (height - y - 1) * scale, scale + 0.6, scale + 0.6);
    }
    ctx.strokeStyle = 'rgba(255,255,255,.85)';
    ctx.lineWidth = 1.5;
    for (let y = 1; y < height; y += 3) for (let x = 1; x < width; x += 3) {
      const i = y * width + x, along = field.along[i], across = field.across[i];
      if (Math.hypot(along, across) < speed * 0.08) continue;
      const px = left + (x + 0.5) * scale, py = top + (height - y - 0.5) * scale;
      const dx = along / speed * 0.8 * scale, dy = -across / speed * 0.8 * scale;
      ctx.beginPath();
      ctx.moveTo(px - dx / 2, py - dy / 2); ctx.lineTo(px + dx / 2, py + dy / 2);
      ctx.lineTo(px + 0.13 * dx - 0.25 * dy, py + 0.13 * dy + 0.25 * dx);
      ctx.stroke();
    }
    const y = top + (height - building.y - building.h) * scale;
    ctx.fillStyle = '#152b3e';
    ctx.fillRect(left + building.x * scale, y, building.w * scale, building.h * scale);
    ctx.strokeStyle = '#ffffff';
    ctx.strokeRect(left + building.x * scale, y, building.w * scale, building.h * scale);
  }, [field, speed]);
  return <figure className="cfd-flow">
    <canvas ref={ref} width={960} height={430} role="img" aria-label="แผนที่ความเร็วลมและลูกศรการไหลผ่านกรอบอาคารในระนาบแนวนอน" />
    <figcaption>ภาพตัดสูง {fmt(field.relativeZ, 1)} ม. เหนือฐาน · ลมเข้าจากซ้าย</figcaption>
    <div className="cfd-key"><span>0</span><span className="cfd-speed-scale" aria-hidden="true" /><span>≥ {fmt(speed * 1.5, 1)} m/s</span></div>
  </figure>;
}


export default function WindCfd({ model, onApply, onShow, onRemove, onCombos }: {
  model: Model;
  onApply: (value: CfdWindSummary) => void;
  onShow: (caseId: string) => void;
  onRemove: (direction: CfdWindDirection) => void;
  onCombos: () => void;
}) {
  const [input, setInput] = useState<CfdWindInput>(() => Object.values(model.meta?.cfdWind ?? {})[0]?.summary.input ?? {
    direction: '+X', speed: 30, density: 1.225, resolution: 'preview',
  });
  const [reply, setReply] = useState<Extract<CfdWorkerReply, { summary: CfdWindSummary }> | null>(null);
  const [running, setRunning] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const workerRef = useRef<Worker | null>(null);
  const progressId = useId();
  const geometry = useMemo(() => cfdWindGeometry(model), [model]);
  const caseId = cfdWindCaseId(input.direction);
  const saved = model.meta?.cfdWind?.[caseId];
  const conflict = !saved && model.cases.some((item) => item.id === caseId);
  const combos = model.combos.filter((item) => Object.hasOwn(item.factors, caseId));
  const usedInDesign = combos.some((item) => item.kind === 'strength' && item.factors[caseId] !== 0);
  const canApply = !!reply && !!geometry && sameCfdWindGeometry(geometry, reply.summary.geometry) && !conflict;
  const alreadyApplied = !!reply && saved?.summary === reply.summary;
  const current = reply?.summary ?? saved?.summary;
  const numericFields = running === null && geometry;

  useEffect(() => () => workerRef.current?.terminate(), []);
  const stop = () => {
    workerRef.current?.terminate();
    workerRef.current = null;
    setRunning(null);
  };
  const change = (next: CfdWindInput) => {
    setInput(next); setReply(null); setError(''); setConfirmRemove(false);
  };
  const run = () => {
    if (!geometry || workerRef.current) return;
    setReply(null); setError(''); setConfirmRemove(false);
    try {
      const worker = new Worker(new URL('../lib/windCfd.worker.ts', import.meta.url), { type: 'module' });
      workerRef.current = worker;
      setRunning(0);
      worker.onmessage = ({ data }: MessageEvent<CfdWorkerReply>) => {
        if (worker !== workerRef.current) return;
        if ('progress' in data) { setRunning(data.progress); return; }
        if ('error' in data) setError(data.error);
        else setReply(data);
        stop();
      };
      worker.onerror = () => { setError('เริ่มตัวคำนวณ CFD ไม่สำเร็จ'); stop(); };
      worker.onmessageerror = () => { setError('อ่านผล CFD ไม่สำเร็จ'); stop(); };
      worker.postMessage({ geometry, input });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      stop();
    }
  };
  return <>
    <p className="dim">จำลองลม 3 มิติรอบกรอบอาคารสี่เหลี่ยมและหลังคาราบ ด้วยความเร็วขาเข้าคงที่ ผลเป็นแรงดันเฉลี่ยสำหรับศึกษาเบื้องต้น การออกแบบตาม มยผ. ใช้กรณีลมตามมาตรฐานแยกต่างหาก</p>
    {geometry ? <p>กรอบอาคาร {fmt(geometry.maxX - geometry.minX, 1)} × {fmt(geometry.maxY - geometry.minY, 1)} × {fmt(geometry.floors.at(-1)!.z - geometry.floors[0].z, 1)} ม. · {geometry.floors.length - 1} ช่วงชั้น</p>
      : <p className="warn">ต้องมีชิ้นส่วนเชื่อมกับจุดต่ออย่างน้อยสองระดับที่กำหนดชื่อชั้นไว้ และขนาดแปลนครบทั้ง X และ Y</p>}
    <fieldset className="cfd-inputs" disabled={!numericFields}>
      <SelectField label="ทิศที่ลมพัดไป" value={input.direction} onChange={(direction) => change({ ...input, direction })} options={CFD_WIND_DIRECTIONS.map((v) => ({ v, l: v }))} />
      <NumField label="ความเร็วลมขาเข้า" unit="m/s" min={0.1} max={100} value={input.speed} onChange={(speed) => change({ ...input, speed })} />
      <NumField label="ความหนาแน่นอากาศ" unit="kg/m³" min={0.8} max={1.6} value={input.density} onChange={(density) => change({ ...input, density })} />
      <SelectField label="ความละเอียดตาข่าย" value={input.resolution} onChange={(resolution) => change({ ...input, resolution })}
        options={[{ v: 'preview', l: 'เร็ว' }, { v: 'standard', l: 'ละเอียดขึ้น' }]} />
    </fieldset>
    <div className="cfd-actions">
      <button type="button" className="btn btn-primary" disabled={!geometry || running !== null} onClick={run}>คำนวณ CFD</button>
      {running !== null && <button type="button" className="btn" onClick={stop}>ยกเลิก</button>}
      {saved && !saved.stale && <button type="button" className="btn" onClick={() => onShow(caseId)}>แสดงลูกศรบนโมเดล</button>}
    </div>
    {running !== null && <div className="field"><label htmlFor={progressId}>กำลังคำนวณสนามลม · {Math.round(running * 100)}%</label><progress id={progressId} value={running} max={1} /></div>}
    {error && <p className="err" role="alert">{error}</p>}
    {conflict && <p className="err">รหัส {caseId} ถูกใช้ในโมเดลแล้ว เปลี่ยนรหัสกรณีเดิมหรือเลือกทิศอื่น</p>}
    {current && <>
      <p className="dim">{reply ? 'ผลรอบล่าสุด' : 'ผลที่บันทึกในโมเดล'} · ทิศ {current.input.direction} · {fmt(current.input.speed, 1)} m/s · {fmt(current.input.density, 3)} kg/m³</p>
      {reply && <FlowSlice field={reply.field} speed={reply.summary.input.speed} />}
      <CfdPressures summary={current} />
      <p className="dim">คำนวณ {current.steps.toLocaleString()} สเต็ป · เฉลี่ย {current.sampled} ตัวอย่าง · แรงต้านเฉลี่ยสองช่วงท้ายต่างกัน {fmt(current.dragChange * 100, 1)}%</p>
      {reply && !canApply && !conflict && <p className="warn">กรอบหรือระดับชั้นเปลี่ยนแล้ว คำนวณ CFD ใหม่ก่อนนำแรงไปใช้</p>}
      {reply && <button className="btn btn-primary" type="button" disabled={!canApply || alreadyApplied} onClick={() => onApply(reply.summary)}>
        {alreadyApplied ? `ใช้ ${caseId} ในโมเดลแล้ว` : `นำแรงเข้า Load Case ${caseId}`}
      </button>}
    </>}
    {saved && <>
      {saved.stale ? <p className="warn">กรณี {caseId} ต้องคำนวณใหม่ให้ตรงกับโมเดลก่อน Run</p> : <p>กรณี {caseId} พร้อมใช้กับการวิเคราะห์ 3D</p>}
      {!usedInDesign && <button className="btn" type="button" onClick={onCombos}>กำหนด Load Combination สำหรับออกแบบ</button>}
      {confirmRemove ? <p className="cfd-actions">
        {combos.length ? `ลบกรณี ${caseId} และชุดรวมที่อ้างถึง ${combos.length} ชุด` : `ลบกรณี ${caseId}`}
        <button className="btn" type="button" onClick={() => { onRemove(input.direction); setConfirmRemove(false); }}>ยืนยันลบ</button>
        <button className="btn" type="button" onClick={() => setConfirmRemove(false)}>เก็บไว้</button>
      </p> : <button className="btn" type="button" onClick={() => setConfirmRemove(true)}>ลบกรณี CFD นี้</button>}
    </>}
  </>;
}
