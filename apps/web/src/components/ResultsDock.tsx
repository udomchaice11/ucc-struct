import { useLayoutEffect, useRef } from 'react';
import type { ForceKey, Model } from '@udomstr/solver';
import type { Display, LabelDensity } from './Viewport';

export type ResultLayer = 'model' | 'loads' | 'force' | 'movement' | 'reaction' | 'design';
export type DisplacementAxis = 'X' | 'Y' | 'Z';
export type ResultSource = 'case' | 'combo';
export const resultLayers: { id: ResultLayer; label: string }[] = [
  { id: 'model', label: 'โมเดล' },
  { id: 'loads', label: 'น้ำหนักบรรทุก' },
  { id: 'force', label: 'แรงภายใน' },
  { id: 'movement', label: 'การแอ่นตัว / เคลื่อนตัว' },
  { id: 'reaction', label: 'แรงปฏิกิริยา' },
  { id: 'design', label: 'ผลออกแบบ' },
];
const forces: { id: ForceKey | 'stress'; title: string }[] = [
  { id: 'M3', title: 'โมเมนต์ M3' }, { id: 'M2', title: 'โมเมนต์ M2' },
  { id: 'V2', title: 'แรงเฉือน V2' }, { id: 'V3', title: 'แรงเฉือน V3' },
  { id: 'N', title: 'แรงตามแกน N' }, { id: 'T', title: 'แรงบิด T' },
  { id: 'stress', title: 'ความเค้น' },
];

export default function ResultsDock({ model, ready, pane, layer, display, axis, source, resultId, scale, showValues, labelDensity, onLayer, onDisplay, onAxis, onSource, onResult, onScale, onValues, onLabelDensity }: {
  model: Model; ready: boolean; pane: string; layer: ResultLayer; display: Display; axis?: DisplacementAxis; source: ResultSource;
  resultId: string; scale: number; showValues: boolean; labelDensity: LabelDensity;
  onLayer: (layer: ResultLayer) => void; onDisplay: (display: Display) => void; onAxis: (axis?: DisplacementAxis | 'beam') => void;
  onSource: (source: ResultSource) => void; onResult: (id: string) => void; onScale: (scale: number) => void; onValues: () => void; onLabelDensity: (density: LabelDensity) => void;
}) {
  const options = source === 'case' ? model.cases : model.combos;
  const dockRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const dock = dockRef.current;
    const shell = dock?.parentElement;
    if (!dock || !shell) return;
    const update = () => shell.style.setProperty('--workspace-controls-height', `${dock.offsetTop + dock.offsetHeight}px`);
    const observer = new ResizeObserver(update);
    update();
    observer.observe(dock);
    return () => {
      observer.disconnect();
      shell.style.removeProperty('--workspace-controls-height');
    };
  }, []);
  return <section ref={dockRef} className="results-dock" aria-label="แท็บผลวิเคราะห์">
    <div className="results-dock__layers" role="group" aria-label="ประเภทผล">
      {resultLayers.map(({ id, label }) => <button type="button" key={id} aria-pressed={layer === id} disabled={!ready && id !== 'model' && id !== 'loads'} onClick={() => onLayer(id)}>{label}</button>)}
    </div>
    <div className="results-dock__controls">
      <span className="chip" title="คลิกมุมมองบนพื้นที่วาดเพื่อเปลี่ยนหน้าที่ตั้งค่า">{pane}</span>
      {layer === 'loads' ? <span className="mute">เลือก Load Case และคานหรือพื้นในแผงโหลด</span> : !ready ? <span className="mute">กด Run เพื่อเปิดผลวิเคราะห์</span> : <>
        {layer !== 'design' && <div className="results-dock__source" role="group" aria-label="แหล่งผลวิเคราะห์">
          <button type="button" aria-pressed={source === 'case'} disabled={!model.cases.length} onClick={() => onSource('case')}>Load Case</button>
          <button type="button" aria-pressed={source === 'combo'} disabled={!model.combos.length} onClick={() => onSource('combo')}>Load Combination</button>
          <select className="tb-select" aria-label={source === 'case' ? 'เลือก Load Case' : 'เลือก Load Combination'} value={resultId} onChange={(event) => onResult(event.target.value)}>
            {options.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.name}</option>)}
          </select>
        </div>}
        {layer === 'force' && <>
          <select className="tb-select" aria-label="ชนิดแรงภายใน" value={display} onChange={(event) => onDisplay(event.target.value as ForceKey | 'stress')}>
            {forces.map((force) => <option key={force.id} value={force.id}>{force.title}</option>)}
          </select>
          {display !== 'stress' && <label><input type="checkbox" checked={showValues} onChange={onValues} /> ตัวเลขบนชิ้นส่วน</label>}
        </>}
        {layer === 'movement' && <select className="tb-select" aria-label="ชนิดการเคลื่อนตัว" value={display === 'beam-deflection' ? 'beam' : axis ?? 'shape'} onChange={(event) => onAxis(event.target.value === 'shape' ? undefined : event.target.value as DisplacementAxis | 'beam')}>
          <option value="beam">แอ่นตัวคานเทียบปลาย</option>
          <option value="shape">รูปเสียรูป 3 แกน</option>
          <option value="X">UX · แนว X</option>
          <option value="Y">UY · แนว Y</option>
          <option value="Z">UZ · แอ่นตัวแนวดิ่ง</option>
        </select>}
        {((layer === 'force' && display !== 'stress') || layer === 'movement') && <label className="results-dock__scale">
          ขยายภาพ <input type="range" aria-label="ขนาดไดอะแกรม" min={0.2} max={4} step={0.1} value={scale} onChange={(event) => onScale(Number(event.target.value))} />
        </label>}
        {layer === 'design' && <span className="mute">สรุปจากชุดโหลดที่ใช้ตรวจออกแบบ · คลิกสมาชิกเพื่อเปิดรายละเอียด</span>}
      </>}
      <label className="results-dock__labels">ป้ายข้อมูล
        <select className="tb-select" value={labelDensity} onChange={(event) => onLabelDensity(event.target.value as LabelDensity)}>
          <option value="auto">อัตโนมัติ</option>
          <option value="selection">เฉพาะที่เลือก</option>
          <option value="off">ซ่อนป้ายข้อมูล</option>
        </select>
      </label>
    </div>
  </section>;
}
