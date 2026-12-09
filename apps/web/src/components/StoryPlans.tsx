import { useMemo } from 'react';
import type { Model } from '@udomstr/solver';
import { fmt } from '../lib/format';

/** XY plan of every story as a drawing: grid lines, slabs, beams and the columns below each level. */
export default function StoryPlans({ model, current, onPick }: { model: Model; current: number; onPick: (z: number) => void }) {
  const data = useMemo(() => {
    const nodes = new Map(model.nodes.map((n) => [n.id, n]));
    const secs = new Map(model.sections.map((s) => [s.id, s]));
    const xs = model.nodes.map((n) => n.x), ys = model.nodes.map((n) => n.y);
    for (const p of model.meta?.slabs ?? []) { xs.push(p.x0, p.x1); ys.push(p.y0, p.y1); }
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const levels = (model.meta?.stories ?? []).slice(1);
    const zs = levels.length ? levels : [...new Set(model.nodes.map((n) => n.z))].sort((a, b) => a - b).slice(1).map((z) => ({ name: fmt(z, 2), z }));
    return {
      x0, x1, y0, y1,
      plans: zs.map((st) => {
        const on = (id: string) => Math.abs(nodes.get(id)!.z - st.z) < 1e-6;
        const beams = model.members.filter((m) => m.kind !== 'column' && on(m.i) && on(m.j)).map((m) => ({ id: m.id, a: nodes.get(m.i)!, b: nodes.get(m.j)!, drop: !!m.offset }));
        const cols = model.members.filter((m) => m.kind === 'column' && Math.abs(Math.max(nodes.get(m.i)!.z, nodes.get(m.j)!.z) - st.z) < 1e-6).map((m) => {
          const top = nodes.get(m.j)!.z >= nodes.get(m.i)!.z ? nodes.get(m.j)! : nodes.get(m.i)!;
          const sh = secs.get(m.section)?.shape;
          return { id: m.id, x: top.x, y: top.y, b: sh?.b ?? 0.3, h: sh?.h ?? 0.3 };
        });
        const slabs = (model.meta?.slabs ?? []).filter((p) => Math.abs(p.z - st.z) < 1e-6);
        return { ...st, beams, cols, slabs };
      }),
    };
  }, [model]);
  const pad = Math.max(data.x1 - data.x0, data.y1 - data.y0) * 0.08 + 0.5;
  const W = data.x1 - data.x0 + 2 * pad, H = data.y1 - data.y0 + 2 * pad;
  const sx = (x: number) => x - data.x0 + pad, sy = (y: number) => data.y1 - y + pad;
  const gx = model.meta?.gridX ?? [], gy = model.meta?.gridY ?? [];
  const sw = Math.max(W, H) / 220;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(240px,1fr))', gap: 10 }}>
      {data.plans.map((p) => (
        <button key={p.name} onClick={() => onPick(p.z)} aria-pressed={Math.abs(p.z - current) < 1e-6} title={`แสดงแปลน ${p.name} ในหน้าต่างแปลน`}
          style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: 8, borderRadius: 10, border: '1px solid', borderColor: Math.abs(p.z - current) < 1e-6 ? 'var(--acc)' : 'var(--line)', background: 'var(--panel-solid)', textAlign: 'left' }}>
          <span style={{ display: 'flex', justifyContent: 'space-between', width: '100%', fontSize: 13 }}><strong>{p.name}</strong><span className="num dim">+{fmt(p.z, 2)} · คาน {p.beams.length} · เสา {p.cols.length}</span></span>
          <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', aspectRatio: `${W} / ${H}`, background: 'var(--bg2)', borderRadius: 6 }} aria-label={`แปลน ${p.name}`}>
            {p.slabs.map((s) => <rect key={s.id} x={sx(s.x0)} y={sy(s.y1)} width={s.x1 - s.x0} height={s.y1 - s.y0} fill="var(--acc-soft)" stroke="none" />)}
            {gx.map((g) => <g key={`x${g.label}`}><line x1={sx(g.x)} x2={sx(g.x)} y1={pad * 0.45} y2={H - pad * 0.45} stroke="var(--line2)" strokeWidth={sw * 0.6} strokeDasharray={`${sw * 4} ${sw * 3}`} /><text x={sx(g.x)} y={pad * 0.4} fontSize={pad * 0.42} textAnchor="middle" fill="var(--mute)">{g.label}</text></g>)}
            {gy.map((g) => <g key={`y${g.label}`}><line y1={sy(g.y)} y2={sy(g.y)} x1={pad * 0.45} x2={W - pad * 0.45} stroke="var(--line2)" strokeWidth={sw * 0.6} strokeDasharray={`${sw * 4} ${sw * 3}`} /><text y={sy(g.y) + pad * 0.15} x={pad * 0.2} fontSize={pad * 0.42} textAnchor="middle" fill="var(--mute)">{g.label}</text></g>)}
            {p.beams.map((b) => <line key={b.id} x1={sx(b.a.x)} y1={sy(b.a.y)} x2={sx(b.b.x)} y2={sy(b.b.y)} stroke={b.drop ? '#d9822b' : 'var(--ink)'} strokeWidth={sw * 1.6} strokeDasharray={b.drop ? `${sw * 3} ${sw * 2}` : undefined} />)}
            {p.cols.map((c) => <rect key={c.id} x={sx(c.x) - c.b / 2} y={sy(c.y) - c.h / 2} width={c.b} height={c.h} fill="var(--ink)" />)}
          </svg>
        </button>
      ))}
    </div>
  );
}
