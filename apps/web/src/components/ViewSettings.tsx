import type { ViewOpts } from './Viewport';

const OPTIONS = [
  ['grid', 'กริด'], ['stories', 'ระดับชั้น'], ['slabs', 'แผ่นพื้น'],
  ['memberLabels', 'ชื่อและเบอร์คาน–เสา'], ['sections', 'ชื่อหน้าตัด'],
  ['slabLoadPaths', 'แนวถ่ายโหลดพื้น'], ['supports', 'จุดรองรับ'],
  ['diaphragms', 'จุดต่อใน Diaphragm'], ['axes', 'แกน XYZ'], ['extrude', 'รูปหน้าตัด 3 มิติ'],
] as const;

export default function ViewSettings({ opts, toggle, slabGrid, onSlabGrid, selected, isolate, onIsolate, onZoom, onFit, onCopy }: {
  opts: ViewOpts; toggle: (key: keyof ViewOpts) => void; slabGrid: boolean; onSlabGrid: () => void;
  selected: boolean; isolate: boolean; onIsolate: () => void; onZoom: () => void; onFit: () => void; onCopy: () => void;
}) {
  return <details className="pane-options">
    <summary className="chip">ตั้งค่ามุมมอง</summary>
    <div className="pane-option-card">
      {OPTIONS.map(([key, label]) => <label key={key}><input type="checkbox" checked={opts[key] ?? key === 'supports'} onChange={() => toggle(key)} />{label}</label>)}
      <label><input type="checkbox" checked={slabGrid} onChange={onSlabGrid} />ตารางพื้นสำหรับแสดงผล</label>
      <label><input type="checkbox" checked={isolate && selected} disabled={!selected} onChange={onIsolate} />แสดงเฉพาะสมาชิกที่เลือก</label>
      <button className="btn" disabled={!selected} onClick={onZoom}>ซูมชิ้นส่วนที่เลือก</button>
      <button className="btn" onClick={onFit}>พอดีหน้าต่าง</button>
      <button className="btn" onClick={onCopy}>ใช้ค่าการแสดงกับอีกมุมมอง</button>
    </div>
  </details>;
}
