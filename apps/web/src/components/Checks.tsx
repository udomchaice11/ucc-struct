import { useMemo, useState } from 'react';
import { equilibriumChecks, memberHandCheck, tributaryChecks, type AnalysisResult, type CheckRow, type LoadResult, type Model } from '@udomstr/solver';
import { fmt } from '../lib/format';

function Rows({ rows, max = 60 }: { rows: CheckRow[]; max?: number }) {
  return (
    <table className="table">
      <thead><tr><th>รายการ</th><th className="r">คำนวณมือ</th><th className="r">FEM</th><th className="r">ต่าง</th><th /></tr></thead>
      <tbody>
        {rows.slice(0, max).map((r) => (
          <tr key={r.item} title={r.how}>
            <td>{r.item}</td>
            <td className="r num">{fmt(r.hand, 1)}</td>
            <td className="r num">{fmt(r.fem, 1)}</td>
            <td className="r num">{fmt(r.diff, 1)}%</td>
            <td className="r"><span className={`chip ${r.ok ? 'ok' : 'warn'}`}>{r.ok ? 'สอดคล้อง' : 'ตรวจ'}</span></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Hand-calculation checks of the stiffness-method results. */
export default function CrossCheckPanel({ model, a, result, selected }: { model: Model; a: AnalysisResult; result: LoadResult | null; selected: string[] }) {
  const [tab, setTab] = useState<'eq' | 'trib' | 'member' | 'about'>('eq');
  const eq = useMemo(() => equilibriumChecks(model, a), [model, a]);
  const trib = useMemo(() => tributaryChecks(model, a), [model, a]);
  const mem = useMemo(() => (selected.length === 1 && result ? (() => { try { return memberHandCheck(model, result, selected[0]); } catch { return null; } })() : null), [model, result, selected]);
  const eqOk = eq.every((r) => r.ok);
  return (
    <>
      <div className="seg" role="tablist" aria-label="ประเภทการตรวจ">
        {([['eq', 'สมดุลแรง'], ['trib', 'แรงในเสา'], ['member', 'ชิ้นที่เลือก'], ['about', 'FEM กับมือ']] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === 'eq' && (
        <>
          <p className="mute" style={{ margin: 0, fontSize: 13 }}>{eqOk ? 'ผลรวมแรงกระทำเท่ากับแรงปฏิกิริยาทุก load case (ต่างไม่เกิน 0.1%)' : 'มีบาง load case ที่แรงไม่สมดุล ตรวจจุดรองรับและการต่อชิ้นส่วน'}</p>
          <Rows rows={eq} />
        </>
      )}
      {tab === 'trib' && (
        trib.length ? (
          <>
            <p className="mute" style={{ margin: 0, fontSize: 13 }}>แรงที่ฐานเสาจากพื้นที่รับน้ำหนัก (tributary area) เทียบกับ FEM ภายใต้ combo ใช้งาน · ต่างกันได้จากความต่อเนื่องของคานและผนังที่ลงขอบอาคาร</p>
            <Rows rows={trib} />
          </>
        ) : <p className="dim" style={{ margin: 0 }}>ใช้ได้กับโมเดลที่มีเส้นกริด</p>
      )}
      {tab === 'member' && (
        mem ? (
          <>
            {mem.steps.map((t) => <div key={t} className="num" style={{ fontSize: 12.5 }}>{t}</div>)}
            <Rows rows={mem.rows} />
          </>
        ) : <p className="dim" style={{ margin: 0 }}>เลือกคานหรือเสา 1 ชิ้นในโมเดล</p>
      )}
      {tab === 'about' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13.5 }}>
          <p style={{ margin: 0 }}>UCC STRUCT วิเคราะห์ด้วยวิธี stiffness method ซึ่งเป็น FEM แบบเดียวกับ SAP2000 และ ETABS ใช้ชิ้นส่วน frame 3 มิติ 12 DOF ที่มีผลเฉลยแม่นตรงสำหรับคานยืดหยุ่นเชิงเส้น (shape function กำลังสาม และแรงปลายคานจากน้ำหนักบรรทุกจริง) แรงภายในตามความยาวคำนวณจาก statics ของแต่ละชิ้นจึงไม่ขึ้นกับการแบ่ง mesh</p>
          <p style={{ margin: 0 }}>ผลจะต่างจากโปรแกรมอื่นเมื่อสมมติฐานโมเดลต่างกัน เช่น พื้นเป็น shell หรือ membrane, rigid end zone ที่จุดต่อ, ค่า cracked section (0.35Ig คาน, 0.7Ig เสา), P-Δ, หรือการกระจายน้ำหนักจากพื้น ให้ตั้งสมมติฐานให้ตรงกันก่อนเทียบ</p>
          <p style={{ margin: 0 }}>Benchmark เทียบผลเฉลยปิด (คานยื่น คานต่อเนื่อง โครงข้อแข็ง) อยู่ที่ Analyze › Benchmark</p>
        </div>
      )}
    </>
  );
}
