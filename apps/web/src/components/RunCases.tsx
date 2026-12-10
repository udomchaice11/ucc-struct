import type { Model } from '@udomstr/solver';
import { analysisSubset } from '../lib/modelReview';

export default function RunCases({ model, selected, onChange }: { model: Model; selected: string[] | null; onChange: (ids: string[] | null) => void }) {
  const ids = selected ?? model.cases.map((entry) => entry.id);
  const combos = analysisSubset(model, selected).combos;
  return <div className="review-table">
    <div className="review-actions">
      <button className="btn" onClick={() => onChange(null)}>เลือกทั้งหมด</button>
      <button className="btn" onClick={() => onChange([])}>ล้างทั้งหมด</button>
    </div>
    <table className="table"><thead><tr><th>รัน</th><th>Load Case</th></tr></thead><tbody>
      {model.cases.map((entry) => <tr key={entry.id}><td><input type="checkbox" aria-label={`รัน ${entry.id}`} checked={ids.includes(entry.id)}
        onChange={(e) => onChange(e.target.checked ? [...ids, entry.id] : ids.filter((id) => id !== entry.id))} /></td><td>{entry.id} · {entry.name}</td></tr>)}
    </tbody></table>
    <p>ชุดรวมที่ได้ {combos.length} / {model.combos.length}{combos.length > 0 && ` · ${combos.map((combo) => combo.id).join(', ')}`}</p>
    <p className="dim">ชุดรวมใช้กรณีที่มีตัวคูณต่างจากศูนย์ครบทุกกรณี การออกแบบอาคารต้องมีผลครบตามชุดออกแบบ</p>
  </div>;
}
