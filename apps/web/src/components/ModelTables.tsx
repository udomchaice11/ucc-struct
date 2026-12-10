import { useMemo, useState } from 'react';
import { memberExtreme, memberStations, type ForceKey, type LoadResult, type Model } from '@udomstr/solver';
import { fmt, FORCE_LABEL } from '../lib/format';
import { memberReviewRows } from '../lib/modelReview';
import { UNIT_SYS, unitOf, type UnitSys } from '../lib/units';

const KINDS = { beam: 'คาน', column: 'เสา', brace: 'ค้ำยัน' } as const;
const KEYS: ForceKey[] = ['N', 'V2', 'V3', 'T', 'M2', 'M3'];
const PAGE_SIZE = 40;

export default function ModelTables({ model, analysisModel, result, source, selected, units, onPick, onSelect, onRename, onSection, onLoads, onExport, onStory, onClose }: {
  model: Model; analysisModel: Model; result: LoadResult | null; source: 'case' | 'combo'; selected: string[]; units: UnitSys;
  onPick: (id: string) => void; onSelect: (ids: string[]) => void; onRename: (id: string, name: string) => void;
  onSection: () => void; onLoads: () => void; onExport: (table: 'model' | 'results', ids: string[], key: ForceKey) => void;
  onStory: (z: number) => void; onClose?: () => void;
}) {
  const [tab, setTab] = useState<'model' | 'results'>('model');
  const [story, setStory] = useState('');
  const [kind, setKind] = useState('');
  const [section, setSection] = useState('');
  const [group, setGroup] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [key, setKey] = useState<ForceKey>('M3');
  const [editing, setEditing] = useState<string>();
  const [name, setName] = useState('');
  const rows = useMemo(() => memberReviewRows(model), [model]);
  const filter = search.toLocaleLowerCase().trim();
  const filtered = rows.filter(({ member, story: level, groups }) =>
    (!story || level?.name === story) && (!kind || member.kind === kind) && (!section || member.section === section)
    && (!group || groups.includes(group)) && (!filter || `${member.id} ${member.name ?? ''}`.toLocaleLowerCase().includes(filter))
    && (tab === 'model' || !!result?.end[member.id]));
  const pageIndex = Math.min(page, Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1));
  const shown = filtered.slice(pageIndex * PAGE_SIZE, (pageIndex + 1) * PAGE_SIZE);
  const ids = filtered.map((row) => row.member.id);
  const active = new Set(selected);
  const activeRows = rows.filter((row) => active.has(row.member.id));
  const groups = [...(model.groups ?? []).map((g) => [`group:${g.name}`, g.name]), ...(model.designGroups ?? []).map((g) => [`mark:${g.name}`, `เบอร์ ${g.name}`])];
  const U = UNIT_SYS[units];
  function filterField(label: string, value: string, set: (v: string) => void, options: string[][]) {
    return <label className="field">{label}<select className="input" aria-label={label} value={value} onChange={(e) => { set(e.target.value); setPage(0); }}>
      <option value="">ทั้งหมด</option>{options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select></label>;
  }
  return <div className="review-table">
    <div className="seg" role="group" aria-label="ชนิดตาราง">
      <button aria-pressed={tab === 'model'} onClick={() => { setTab('model'); setPage(0); }}>ข้อมูลโมเดล</button>
      <button aria-pressed={tab === 'results'} onClick={() => { setTab('results'); setPage(0); }}>ผลวิเคราะห์</button>
    </div>
    <div className="review-filters">
      {filterField('ชั้น', story, setStory, (model.meta?.stories ?? []).map((s) => [s.name, s.name]))}
      {filterField('ชนิด', kind, setKind, Object.entries(KINDS))}
      {filterField('หน้าตัด', section, setSection, model.sections.map((s) => [s.id, s.name]))}
      {filterField('กลุ่ม', group, setGroup, groups)}
      <label className="field">ชื่อหรือรหัส<input className="input" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} /></label>
      {tab === 'results' && <label className="field">แรงแกนท้องถิ่น<select className="input" value={key} onChange={(e) => setKey(e.target.value as ForceKey)}>{KEYS.map((k) => <option key={k} value={k}>{FORCE_LABEL[k]}</option>)}</select></label>}
    </div>
    {(model.meta?.stories ?? []).length > 0 && <div className="review-stories">
      {(model.meta?.stories ?? []).map((s) => <button key={s.name} className="chip" onClick={() => { setStory(s.name); setPage(0); onStory(s.z); }}>{s.name} · {fmt(s.z, 2)} m</button>)}
    </div>}
    <div className="review-actions">
      <button className="btn" disabled={!ids.length} onClick={() => onSelect(ids)}>เลือกตามตัวกรอง ({ids.length})</button>
      <button className="btn" disabled={!selected.length} onClick={() => onSelect([])}>ล้างการเลือก</button>
      {tab === 'model' && <>
        <button className="btn" disabled={!selected.length} onClick={() => { onClose?.(); onSection(); }}>กำหนดหน้าตัด</button>
        <button className="btn" disabled={!activeRows.some((r) => r.member.kind !== 'column')} onClick={() => { onClose?.(); onLoads(); }}>กำหนดโหลดคาน</button>
      </>}
      <button className="btn" disabled={!ids.length} onClick={() => onExport(tab, ids, key)}>CSV ตารางนี้</button>
    </div>
    <p className="dim" role="status">เลือก {selected.length} ชิ้น{activeRows.length > 0 && ` · ${[...new Set(activeRows.map((r) => r.story?.name ?? 'นอกระดับชั้น'))].join(', ')}`}
      {tab === 'results' && (result ? ` · ${source === 'case' ? 'Load Case' : 'Load Combination'} ${result.id} · ${unitOf(units, key)}` : ' · รันวิเคราะห์เพื่อเปิดตารางผล')}</p>
    <div className="table-scroll"><table className="table">
      <thead><tr><th>เลือก</th><th>ชั้น</th><th>ชื่อ / รหัส</th>{tab === 'model' ? <><th>หน้าตัด</th><th>L (m)</th><th>ชื่อชิ้นส่วน</th></> : <><th>ต่ำสุด</th><th>สูงสุด</th></>}</tr></thead>
      <tbody>{shown.map(({ member, story, length, section }) => {
        const st = tab === 'results' && result ? memberStations(analysisModel, result, member.id, 21, false) : null;
        const ex = st && memberExtreme(st, key);
        const checked = active.has(member.id);
        return <tr key={member.id} data-selected={checked}>
          <td><input type="checkbox" aria-label={`เลือก ${member.name ?? member.id}`} checked={checked} onChange={() => onSelect(checked ? selected.filter((id) => id !== member.id) : [...selected, member.id])} /></td>
          <td>{story?.name ?? '—'}</td>
          <td><button className="chip" title={member.id} onClick={() => onPick(member.id)}>{member.name ?? member.id}</button></td>
          {tab === 'model' ? <><td>{section}</td><td>{length === undefined ? '—' : fmt(length, 2)}</td>
            <td>{editing === member.id ? <form className="review-edit" onSubmit={(e) => { e.preventDefault(); onRename(member.id, name); setEditing(undefined); }}>
              <input className="input" autoFocus value={name} aria-label="ชื่อใหม่" onChange={(e) => setName(e.target.value)} />
              <button className="btn">บันทึก</button><button type="button" className="btn" onClick={() => setEditing(undefined)}>ยกเลิก</button>
            </form> : <button className="btn" onClick={() => { setEditing(member.id); setName(member.name ?? ''); }}>แก้ชื่อ</button>}</td></>
            : <><td className="num">{ex && fmt(ex.min * U.f, U.d)}</td><td className="num">{ex && fmt(ex.max * U.f, U.d)}</td></>}
        </tr>;
      })}</tbody>
    </table></div>
    {filtered.length > PAGE_SIZE && <div className="review-actions">
      <button className="btn" disabled={pageIndex === 0} onClick={() => setPage(pageIndex - 1)}>ก่อนหน้า</button>
      <span>{pageIndex + 1} / {Math.ceil(filtered.length / PAGE_SIZE)}</span>
      <button className="btn" disabled={(pageIndex + 1) * PAGE_SIZE >= filtered.length} onClick={() => setPage(pageIndex + 1)}>ถัดไป</button>
    </div>}
  </div>;
}
