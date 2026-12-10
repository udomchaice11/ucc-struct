import { useEffect, useId, useRef, useState } from 'react';
import { listText, parseList } from '../lib/format';

export function NumField({ label, value, unit, onChange, min = 0, max = 1e6 }: { label: string; value: number; unit?: string; onChange: (v: number) => void; min?: number; max?: number }) {
  const [t, setT] = useState(String(value));
  const [bad, setBad] = useState(false);
  useEffect(() => setT(String(value)), [value]);
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}{unit && <span className="dim"> · {unit}</span>}</label>
      <input id={id} className="input num" inputMode="decimal" value={t} aria-invalid={bad}
        onChange={(e) => {
          setT(e.target.value);
          const v = parseFloat(e.target.value);
          const ok = Number.isFinite(v) && v >= min && v <= max && /^\s*-?\d*\.?\d+\s*$/.test(e.target.value);
          setBad(!ok);
          if (ok) onChange(v);
        }} />
      {bad && <span className="err">ใส่ตัวเลข {min}–{max}</span>}
    </div>
  );
}

export function ListField({ label, value, onChange, hint }: { label: string; value: number[]; onChange: (v: number[]) => void; hint: string }) {
  const [t, setT] = useState(listText(value));
  const [bad, setBad] = useState(false);
  const emitted = useRef<number[] | null>(null);
  useEffect(() => {
    if (emitted.current === value) return;
    setT(listText(value));
    setBad(false);
  }, [value]);
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label} <span className="dim">· m</span></label>
      <input id={id} className="input num" value={t} aria-invalid={bad}
        onChange={(e) => {
          setT(e.target.value);
          const v = parseList(e.target.value);
          setBad(!v);
          if (v) {
            emitted.current = v;
            onChange(v);
          }
        }} />
      <span className={bad ? 'err' : 'dim'} style={{ fontSize: 12 }}>{bad ? 'รูปแบบ เช่น 6, 6, 6 หรือ 6×3' : hint}</span>
    </div>
  );
}

export function SelectField<T extends string | number>({ label, value, options, onChange, disabled }: { label: string; value: T; options: { v: T; l: string }[]; onChange: (v: T) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select disabled={disabled} id={id} className="input" value={String(value)} onChange={(e) => {
        const o = options.find((x) => String(x.v) === e.target.value);
        if (o) onChange(o.v);
      }}>
        {options.map((o) => <option key={String(o.v)} value={String(o.v)}>{o.l}</option>)}
      </select>
    </div>
  );
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { v: T; l: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="field">
      <span className="lbl">{label}</span>
      <div className="seg" role="group" aria-label={label}>
        {options.map((o) => <button key={o.v} type="button" aria-pressed={value === o.v} onClick={() => onChange(o.v)}>{o.l}</button>)}
      </div>
    </div>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 40, cursor: 'pointer' }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} style={{ width: 18, height: 18, accentColor: 'var(--acc)' }} />
      <span>{label}</span>
    </label>
  );
}

export const STEEL_GRADES = [
  { v: 235, l: 'SR24 · fy 235 MPa' },
  { v: 295, l: 'SD30 · fy 295 MPa' },
  { v: 390, l: 'SD40 · fy 390 MPa' },
  { v: 490, l: 'SD50 · fy 490 MPa' },
];
