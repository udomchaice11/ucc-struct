import { useRef, useState } from 'react';
import { Paperclip, Send, Sparkles, X } from 'lucide-react';
import type { BuildingParams, Model, Op } from '@udomstr/solver';
import type { Backend } from '../api';

export interface AiAction { params?: Partial<BuildingParams>; ops?: Op[] }
interface Msg { role: 'user' | 'ai'; text: string; action?: AiAction; applied?: boolean; file?: string }

const LS_KEY = 'ucc.gemini.key';
const LS_MODEL = 'ucc.gemini.model';
const MAX_FILE = 15 * 1024 * 1024;
const ALLOWED_OPS = ['section', 'release', 'upturn', 'drop', 'lineLoad', 'support', 'designGroup', 'group', 'color', 'divide', 'delete', 'slab', 'slabDelete', 'stair', 'columnOnBeam'];

const SCHEMA = `BuildingParams (หน่วย m, kN, MPa, kN/m²):
{ name, xSpans: number[], ySpans: number[], storyHeights: number[] (จากชั้นล่างขึ้นบน),
  column: {b,h}, beam: {b,h}, fc, fy, fys,
  slab: { type: 'two-way'|'one-way-x'|'one-way-y'|'plank', t, plankDl, topping },
  cantilever: { xNeg, xPos, yNeg, yPos }, sdl, ll, roofLl,
  wall: { load, where: 'perimeter'|'all'|'none' },
  wind: { method: 'ministerial'|'dpt1311'|'diaphragm'|'facade'|'none', px, py, terrain: 'urban'|'open', zone: '1'|'2'|'3'|'4A'|'4B', exposure: 'A'|'B', Iw },
  seismic: { method: 'thai'|'cs', cs, k, Ss, S1, site: 'A'..'E', Ie, system: 'rc-omf'|'rc-imf'|'rc-smf'|'steel-omf' },
  combos: 'aci'|'thai2566', qa, xLabels?: string[], yLabels?: string[], storyNames?: string[] }
Op (แก้โมเดล ใช้ id ชิ้นส่วนที่มีอยู่เท่านั้น):
{op:'section', members, b, h} · {op:'release', members, end:'i'|'j'|'both', dofs:['M3'|'M2'|'T'], on} · {op:'upturn', members, on}
{op:'drop', members, dz} · {op:'lineLoad', members, case, w (ลบ = ลง)} · {op:'support', nodes, fix:[UX,UY,UZ,RX,RY,RZ] booleans หรือ null}
{op:'designGroup', name, members} · {op:'group', name, members} · {op:'color', members, color:'#rrggbb'} · {op:'divide', members, n} · {op:'delete', members}
{op:'slab', x0,y0,x1,y1,z, type:'two-way'|'one-way-x'|'one-way-y', t, sdl, ll}`;

function systemText(params: BuildingParams, model: Model, imported: boolean) {
  const nodes = new Map(model.nodes.map((n) => [n.id, n]));
  const sample = model.members.slice(0, 12).map((m) => `${m.id} (${m.kind}, ${nodes.get(m.i)?.z}→${nodes.get(m.j)?.z})`).join(', ');
  return `คุณคือผู้ช่วยวิศวกรโครงสร้างใน UCC STRUCT ตอบเป็นภาษาไทยสั้นและชัด
ตอบเป็น JSON เท่านั้น: {"reply": string, "params": object|null, "ops": array|null}
- "params": เฉพาะฟิลด์ของ BuildingParams ที่ต้องเปลี่ยน (โมเดลจากวิซาร์ด) เช่น ผู้ใช้สั่ง "เพิ่มเป็น 6 ชั้น" หรืออ่านแบบ PDF แล้วได้ระยะกริด ความสูงชั้น ขนาดเสาคาน
- "ops": รายการแก้ไขโมเดล ใช้ id ชิ้นส่วนหรือ node ที่มีอยู่จริงเท่านั้น
- ถ้าอ่านไฟล์แบบ ให้สรุปสิ่งที่อ่านได้ใน reply บอกค่าที่ไม่แน่ใจ และใส่ params จากแบบ
- ถ้าไม่ต้องแก้ไขโมเดล ให้ params และ ops เป็น null
- ห้ามเดาค่ามาตรฐานหรือค่ากฎหมายที่ไม่แน่ใจ ให้บอกผู้ใช้ตรวจ
${SCHEMA}
โมเดลปัจจุบัน${imported ? ' (นำเข้าจากไฟล์ ใช้ ops เท่านั้น ไม่ใช้ params)' : ''}: ${model.nodes.length} node, ${model.members.length} ชิ้นส่วน
ชั้น: ${(model.meta?.stories ?? []).map((s) => `${s.name}@${s.z}`).join(', ')}
กริด X: ${(model.meta?.gridX ?? []).map((g) => `${g.label}@${g.x}`).join(', ')} · กริด Y: ${(model.meta?.gridY ?? []).map((g) => `${g.label}@${g.y}`).join(', ')}
หน้าตัด: ${model.sections.map((s) => s.name).join(', ')} · load case: ${model.cases.map((c) => c.id).join(', ')}
ตัวอย่าง id ชิ้นส่วน: ${sample}
params ปัจจุบัน: ${JSON.stringify(params)}`;
}

/** Gemini API (AI Studio) key or Vertex AI express-mode key ("AQ."): try the matching endpoint first, then the other. */
async function geminiDirect(key: string, model: string, body: string): Promise<Response> {
  const headers = { 'content-type': 'application/json', 'x-goog-api-key': key };
  const m = encodeURIComponent(model);
  const studio = () => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: 'POST', headers, body });
  const vm = model.endsWith('-latest') ? 'gemini-2.5-flash' : m;
  const vertex = () => fetch(`https://aiplatform.googleapis.com/v1/publishers/google/models/${vm}:generateContent`, { method: 'POST', headers, body });
  const [first, second] = key.startsWith('AQ.') ? [vertex, studio] : [studio, vertex];
  const r = await first().catch(() => null);
  if (r && (r.ok || ![400, 401, 403, 404].includes(r.status))) return r;
  const r2 = await second().catch(() => null);
  if (r2 && (r2.ok || !r)) return r2;
  if (r) return r;
  throw new Error('เชื่อมต่อ Google ไม่ได้');
}

const toB64 = (buf: ArrayBuffer) => {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** Gemini assistant: commands in Thai, and reading drawings (PDF, images, DXF text) into the model. */
export default function AiPanel({ backend, serverAi, params, model, imported, onApply }: { backend: Backend; serverAi: boolean; params: BuildingParams; model: Model; imported: boolean; onApply: (a: AiAction) => string }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(() => { try { return localStorage.getItem(LS_KEY) ?? ''; } catch { return ''; } });
  const [gm, setGm] = useState(() => { try { return localStorage.getItem(LS_MODEL) ?? 'gemini-flash-latest'; } catch { return 'gemini-flash-latest'; } });
  const fileRef = useRef<HTMLInputElement>(null);
  const useServer = backend === 'server' && serverAi;

  const send = async () => {
    const prompt = text.trim() || (file ? 'อ่านแบบนี้แล้วสร้างโมเดลอาคาร' : '');
    if (!prompt) return;
    if (!useServer && !key) { setMsgs((m) => [...m, { role: 'ai', text: 'ใส่ Gemini API key ก่อน (ด้านล่าง) หรือให้ผู้ดูแลระบบตั้ง GEMINI_API_KEY ใน Cloudflare' }]); return; }
    const parts: unknown[] = [{ text: prompt }];
    if (file) {
      if (file.size > MAX_FILE) { setMsgs((m) => [...m, { role: 'ai', text: 'ไฟล์ใหญ่เกิน 15 MB' }]); return; }
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      if (['dwg', 'skp', 'rvt'].includes(ext)) { setMsgs((m) => [...m, { role: 'ai', text: `ไฟล์ .${ext} เป็นรูปแบบปิดที่ AI และเบราว์เซอร์อ่านโดยตรงไม่ได้ ให้ export เป็น PDF หรือ DXF แล้วส่งใหม่` }]); return; }
      if (['dxf', 'txt', 'csv', 's2k', 'e2k', 'mgt'].includes(ext)) parts.push({ text: `ไฟล์ ${file.name}:\n${(await file.text()).slice(0, 200_000)}` });
      else {
        const mime = ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
        parts.push({ inlineData: { mimeType: mime, data: toB64(await file.arrayBuffer()) } });
      }
    }
    const body = JSON.stringify({
      systemInstruction: { parts: [{ text: systemText(params, model, imported) }] },
      contents: [...msgs.slice(-6).map((m) => ({ role: m.role === 'ai' ? 'model' : 'user', parts: [{ text: m.text }] })), { role: 'user', parts }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
    });
    setMsgs((m) => [...m, { role: 'user', text: prompt, file: file?.name }]);
    setText(''); setFile(null); setBusy(true);
    try {
      const r = useServer
        ? await fetch('api/ai', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body })
        : await geminiDirect(key.trim(), gm, body);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error?.message ?? j?.error ?? `HTTP ${r.status}`);
      const out = (j.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('');
      let parsed: { reply?: string; params?: Partial<BuildingParams> | null; ops?: Op[] | null } = {};
      try { parsed = JSON.parse(out); } catch { parsed = { reply: out }; }
      const ops = (parsed.ops ?? []).filter((o) => o && ALLOWED_OPS.includes((o as { op: string }).op));
      const action: AiAction | undefined = (parsed.params && Object.keys(parsed.params).length) || ops.length ? { params: imported ? undefined : parsed.params ?? undefined, ops: ops.length ? ops : undefined } : undefined;
      setMsgs((m) => [...m, { role: 'ai', text: parsed.reply ?? 'ไม่มีคำตอบ', action }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: 'ai', text: `เรียก Gemini ไม่สำเร็จ: ${(e as Error).message}` }]);
    } finally {
      setBusy(false);
    }
  };

  const describe = (a: AiAction) => [
    a.params ? `ปรับโมเดล: ${Object.keys(a.params).join(', ')}` : '',
    a.ops ? `แก้ไข ${a.ops.length} รายการ: ${[...new Set(a.ops.map((o) => o.op))].join(', ')}` : '',
  ].filter(Boolean).join(' · ');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 340, overflow: 'auto' }}>
        {!msgs.length && (
          <div className="dim" style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span><Sparkles size={14} /> ลองพิมพ์ เช่น</span>
            <span>• "เพิ่มเป็น 8 ชั้น ชั้นล่างสูง 4 m ที่เหลือ 3.2 m"</span>
            <span>• "เปลี่ยนคานชั้น 2 ทั้งหมดเป็น 30×70"</span>
            <span>• "ใช้แรงลมตามกฎกระทรวงแบบที่โล่ง และแผ่นดินไหว มยผ. ชั้นดิน D"</span>
            <span>• แนบแบบ PDF แล้วพิมพ์ "อ่านกริด ความสูงชั้น ขนาดเสาคาน แล้วสร้างโมเดล"</span>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '92%', padding: '8px 10px', borderRadius: 10, background: m.role === 'user' ? 'var(--acc-soft)' : 'var(--bg2)', border: '1px solid var(--line)', fontSize: 13.5, whiteSpace: 'pre-wrap' }}>
            {m.file && <div className="dim" style={{ fontSize: 12 }}><Paperclip size={12} /> {m.file}</div>}
            {m.text}
            {m.action && (
              <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span className="dim" style={{ fontSize: 12.5 }}>{describe(m.action)}</span>
                <button className="btn btn-primary" disabled={m.applied} onClick={() => { const r = onApply(m.action!); setMsgs((x) => x.map((y, k) => (k === i ? { ...y, applied: true } : y)).concat({ role: 'ai', text: r })); }}>{m.applied ? 'ใช้แล้ว' : 'ใช้การแก้ไขนี้กับโมเดล'}</button>
              </div>
            )}
          </div>
        ))}
        {busy && <span className="dim" style={{ fontSize: 13 }}>กำลังถาม Gemini…</span>}
      </div>
      {file && <span className="chip" style={{ alignSelf: 'flex-start' }}><Paperclip size={12} />{file.name}<button className="icon-btn" style={{ width: 20, height: 20 }} onClick={() => setFile(null)} aria-label="เอาไฟล์ออก"><X size={12} /></button></span>}
      <form style={{ display: 'flex', gap: 6 }} onSubmit={(e) => { e.preventDefault(); if (!busy) send(); }}>
        <button type="button" className="icon-btn" onClick={() => fileRef.current?.click()} aria-label="แนบไฟล์แบบ" title="แนบ PDF รูปภาพ หรือ DXF"><Paperclip size={16} /></button>
        <input className="input" style={{ flex: 1 }} value={text} onChange={(e) => setText(e.target.value)} placeholder="สั่งงานหรือถามเรื่องโมเดล…" aria-label="ข้อความถึงผู้ช่วย AI" />
        <button className="btn btn-primary" disabled={busy} aria-label="ส่ง"><Send size={16} /></button>
      </form>
      <input ref={fileRef} type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.dxf,.txt,.csv,.dwg,.skp" onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
      {useServer ? (
        <p className="dim" style={{ margin: 0, fontSize: 12.5 }}>ใช้คีย์ Gemini ของเซิร์ฟเวอร์ (ผู้ดูแลระบบตั้งไว้) ข้อความและไฟล์ที่ส่งจะไปที่ Google · บัญชีฟรีของ Gemini อาจนำข้อมูลไปพัฒนาโมเดล อย่าส่งแบบที่เป็นความลับ</p>
      ) : (
        <details>
          <summary style={{ cursor: 'pointer', fontSize: 13 }}>ตั้งค่า Gemini API key {key ? '(ตั้งแล้ว)' : ''}</summary>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
            <input className="input" type="password" value={key} onChange={(e) => { setKey(e.target.value); try { localStorage.setItem(LS_KEY, e.target.value); } catch { /* storage unavailable */ } }} placeholder="API key (AI Studio หรือ Vertex AI express)" aria-label="Gemini API key" autoComplete="off" />
            <input className="input" value={gm} onChange={(e) => { setGm(e.target.value); try { localStorage.setItem(LS_MODEL, e.target.value); } catch { /* storage unavailable */ } }} aria-label="ชื่อโมเดล Gemini" />
          </div>
          <p className="dim" style={{ margin: '6px 0 0', fontSize: 12.5 }}>คีย์เก็บในเบราว์เซอร์นี้เท่านั้น บนระบบจริงให้ผู้ดูแลตั้ง GEMINI_API_KEY เป็น Secret ใน Cloudflare แทน เพื่อไม่ต้องแจกคีย์ · บัญชีฟรีของ Gemini อาจนำข้อมูลไปพัฒนาโมเดล</p>
        </details>
      )}
    </div>
  );
}
