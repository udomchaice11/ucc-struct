import { useState } from 'react';
import type { LoadCase, Model, Op } from '@udomstr/solver';

export default function LoadDefinitions({ model, onApply }: { model: Model; onApply: (op: Op) => void }) {
  const [tab, setTab] = useState<'case' | 'combo'>('case');
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [caseKind, setCaseKind] = useState<LoadCase['kind']>('other');
  const [weight, setWeight] = useState('0');
  const [service, setService] = useState(false);
  const [factors, setFactors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const cases = tab === 'case';
  const load = (key: string, forCase: boolean) => {
    const loadCase = forCase ? model.cases.find((item) => item.id === key) : undefined;
    const combo = !forCase ? model.combos.find((item) => item.id === key) : undefined;
    setId(key);
    setName(loadCase?.name ?? combo?.name ?? '');
    setCaseKind(loadCase?.kind ?? 'other');
    setWeight(String(loadCase?.selfWeight ?? 0));
    setService(combo?.kind === 'service');
    setFactors(Object.fromEntries(Object.entries(combo?.factors ?? {}).map(([code, factor]) => [code, String(factor)])));
    setError('');
  };
  const commit = () => {
    const key = id.trim();
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(key) || key in Object.prototype) return setError('กรอกรหัสด้วยตัวอักษรอังกฤษ ตัวเลข ขีดกลาง หรือขีดล่าง');
    if ((cases ? model.combos : model.cases).some((item) => item.id === key)) return setError('รหัสนี้ใช้อยู่ในอีกหมวดหนึ่ง');
    if (!name.trim()) return setError('กรอกชื่อรายการ');
    if (cases) {
      const selfWeight = Number(weight);
      if (!weight.trim() || !Number.isFinite(selfWeight)) return setError('ตัวคูณน้ำหนักตัวเองต้องเป็นตัวเลข');
      onApply({ op: 'loadCase', value: { id: key, name: name.trim(), kind: caseKind, selfWeight } });
    } else {
      const entries = model.cases.flatMap((item) => factors[item.id]?.trim() ? [[item.id, Number(factors[item.id])] as const] : []);
      if (!entries.length || entries.some(([, factor]) => !Number.isFinite(factor)) || !entries.some(([, factor]) => factor !== 0)) return setError('กรอกตัวคูณที่เป็นตัวเลขอย่างน้อยหนึ่งกรณี');
      onApply({ op: 'loadCombo', value: { id: key, name: name.trim(), kind: service ? 'service' : 'strength', factors: Object.fromEntries(entries) } });
    }
    setError('');
  };
  return <>
    <div className="seg" role="group" aria-label="หมวดการกำหนดโหลด">
      <button aria-pressed={cases} onClick={() => { setTab('case'); load('', true); }}>Load Cases</button>
      <button aria-pressed={!cases} onClick={() => { setTab('combo'); load('', false); }}>Load Combinations</button>
    </div>
    <div className="field"><label htmlFor="load-template">สร้างใหม่หรือแก้รายการเดิม</label>
      <select id="load-template" className="input" value={(cases ? model.cases : model.combos).some((item) => item.id === id) ? id : ''} onChange={(e) => load(e.target.value, cases)}>
        <option value="">สร้างใหม่</option>
        {(cases ? model.cases : model.combos).map((item) => <option key={item.id} value={item.id}>{item.id} · {item.name}</option>)}
      </select>
    </div>
    <label className="field">รหัส <input className="input" value={id} onChange={(e) => setId(e.target.value)} /></label>
    <label className="field">ชื่อ <input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
    {cases ? <>
      <label className="field">ประเภท <select aria-label="ประเภท Load Case" className="input" value={caseKind} onChange={(e) => setCaseKind(e.target.value as LoadCase['kind'])}>
        <option value="dead">คงที่</option><option value="superdead">คงที่เพิ่ม</option><option value="live">จร</option><option value="wind">ลม</option><option value="seismic">แผ่นดินไหว</option><option value="other">อื่น ๆ</option>
      </select></label>
      <label className="field">ตัวคูณน้ำหนักตัวเอง <input className="input" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} /></label>
    </> : <>
      <label><input type="checkbox" checked={service} onChange={(e) => setService(e.target.checked)} /> ชุดโหลดใช้งาน (Service)</label>
      {model.cases.map((item) => <label className="field" key={item.id}>{item.id} · {item.name}
        <input className="input" inputMode="decimal" placeholder="ตัวคูณ" value={factors[item.id] ?? ''} onChange={(e) => setFactors({ ...factors, [item.id]: e.target.value })} />
      </label>)}
    </>}
    {error && <p className="err" role="alert">{error}</p>}
    <button className="btn btn-primary" onClick={commit}>ใช้กับโมเดล</button>
  </>;
}
