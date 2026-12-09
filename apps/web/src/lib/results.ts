import type { LoadResult, Model } from '@udomstr/solver';

/** Average lateral displacement per level, then inter-story drift ratio (top story first). */
export function storyDrift(model: Model, r: LoadResult) {
  const stories = model.meta?.stories ?? [];
  const avg = new Map<number, [number, number, number]>();
  model.nodes.forEach((n, i) => {
    const a = avg.get(n.z) ?? [0, 0, 0];
    a[0] += r.disp[i * 6]; a[1] += r.disp[i * 6 + 1]; a[2] += 1;
    avg.set(n.z, a);
  });
  const rows: { name: string; h: number; dx: number; dy: number; ratio: number }[] = [];
  for (let k = 1; k < stories.length; k++) {
    const a = avg.get(stories[k].z), b = avg.get(stories[k - 1].z);
    if (!a || !b) continue;
    const h = stories[k].z - stories[k - 1].z;
    const dx = a[0] / a[2] - b[0] / b[2], dy = a[1] / a[2] - b[1] / b[2];
    rows.push({ name: stories[k].name, h, dx, dy, ratio: Math.max(Math.abs(dx), Math.abs(dy)) / h });
  }
  return rows.reverse();
}

/** Concrete quantities: volume and weight by member type, plus slabs. */
export function quantities(model: Model) {
  const nodes = new Map(model.nodes.map((n) => [n.id, n]));
  const secs = new Map(model.sections.map((s) => [s.id, s]));
  const rows = new Map<string, { kind: string; section: string; n: number; L: number; V: number }>();
  for (const m of model.members) {
    const a = nodes.get(m.i)!, b = nodes.get(m.j)!;
    const L = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const s = secs.get(m.section)!;
    const key = `${m.kind}|${s.id}`;
    const r = rows.get(key) ?? { kind: m.kind === 'column' ? 'เสา' : 'คาน', section: s.name, n: 0, L: 0, V: 0 };
    r.n += 1; r.L += L; r.V += s.A * L;
    rows.set(key, r);
  }
  const out = [...rows.values()];
  const slabs = model.meta?.slabs ?? [];
  if (slabs.length) {
    const V = slabs.reduce((acc, p) => acc + (p.x1 - p.x0) * (p.y1 - p.y0) * p.thickness, 0);
    const A = slabs.reduce((acc, p) => acc + (p.x1 - p.x0) * (p.y1 - p.y0), 0);
    out.push({ kind: 'พื้น', section: `${slabs.length} แผง · ${A.toFixed(1)} m²`, n: slabs.length, L: 0, V });
  }
  return out;
}
