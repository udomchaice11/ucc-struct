import { memberAxes, memberEnds, toGlobal } from './frame';
import { checkPunching, type PunchingInput } from './punching';
import type { AnalysisResult, Model, NodeDef, ShellDef } from './types';

const EPS = 1e-6;

/** Extract current, concurrent forces for an interior flat plate directly supported by columns. */
export function modelPunching(model: Model, analysis: AnalysisResult, memberId: string, depth: number) {
  const column = model.members.find((m) => m.id === memberId && m.kind === 'column');
  const section = model.sections.find((s) => s.id === column?.section)?.shape;
  const nodes = new Map(model.nodes.map((n) => [n.id, n]));
  const i = nodes.get(column?.i ?? ''), j = nodes.get(column?.j ?? '');
  if (!column || !i || !j || section?.kind !== 'rect' || model.analysis?.dim !== '3D') return undefined;
  const node = i.z > j.z ? i : j;
  const xy = Math.abs((column.angle ?? 0) % 180);
  if (Math.min(xy, 180 - xy, Math.abs(xy - 90)) > EPS) return undefined;
  const width = Math.abs(xy - 90) < EPS ? section.b : section.h;
  const length = Math.abs(xy - 90) < EPS ? section.h : section.b;
  const connected = model.members.filter((m) => m.i === node.id || m.j === node.id);
  const vertical = (n: NodeDef) => Math.abs(n.x - node.x) < EPS && Math.abs(n.y - node.y) < EPS;
  const axes = connected.map((m) => {
    const start = nodes.get(m.i), end = nodes.get(m.j);
    if (m.kind !== 'column' || !start || !end || !vertical(start) || !vertical(end) || m.offset) return undefined;
    return { m, axis: memberAxes(...memberEnds(start, end), m.angle), offset: m.i === node.id ? 0 : 6 };
  });
  if (axes.some((x) => !x) || connected.length > 2) return undefined;
  const halfX = (width + depth / 1000) / 2;
  const halfY = (length + depth / 1000) / 2;
  const inside = (n: NodeDef) => Math.abs(n.z - node.z) < EPS && Math.abs(n.x - node.x) <= halfX + EPS && Math.abs(n.y - node.y) <= halfY + EPS;
  if (model.supports.some((s) => inside(nodes.get(s.node)!) && (s.fix.some(Boolean) || s.spring?.some(Boolean)))) return undefined;
  if (model.nodalLoads.some((l) => inside(nodes.get(l.node)!) && (l.F[2] || l.F[3] || l.F[4]))) return undefined;

  const pieces: { shell: ShellDef; x0: number; x1: number; y0: number; y1: number; area: number }[] = [];
  for (const shell of model.shells ?? []) {
    const corners = shell.nodes.map((key) => nodes.get(key)!);
    const xs = corners.map((n) => n.x - node.x), ys = corners.map((n) => n.y - node.y);
    if (Math.min(...xs) >= halfX - EPS || Math.max(...xs) <= -halfX + EPS || Math.min(...ys) >= halfY - EPS || Math.max(...ys) <= -halfY + EPS) continue;
    if (corners.every((n) => Math.abs(n.z - node.z) >= EPS)) continue;
    if (corners.some((n) => Math.abs(n.z - node.z) >= EPS) || shell.winkler || shell.selfWeight !== false) return undefined;
    const cornersRectangular = xs.every((x) => Math.abs(x - Math.min(...xs)) < EPS || Math.abs(x - Math.max(...xs)) < EPS)
      && ys.every((y) => Math.abs(y - Math.min(...ys)) < EPS || Math.abs(y - Math.max(...ys)) < EPS);
    if (!cornersRectangular) return undefined;
    const x0 = Math.max(-halfX, Math.min(...xs)), x1 = Math.min(halfX, Math.max(...xs));
    const y0 = Math.max(-halfY, Math.min(...ys)), y1 = Math.min(halfY, Math.max(...ys));
    pieces.push({ shell, x0, x1, y0, y1, area: (x1 - x0) * (y1 - y0) });
  }
  if (!pieces.length || pieces.some(({ shell }) => !shell.nodes.some((key) => key === node.id) && !shell.panel)) return undefined;
  const totalArea = pieces.reduce((s, p) => s + p.area, 0);
  if (Math.abs(totalArea - 4 * halfX * halfY) > EPS) return undefined;
  const unique = new Set(pieces.map((p) => p.shell.id));
  if (!(model.shells ?? []).some((s) => unique.has(s.id) && s.nodes.includes(node.id))) return undefined;
  if (pieces.some((p, k) => pieces.slice(k + 1).some((q) => Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0) > EPS
    && Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0) > EPS))) return undefined;
  const { shell: first } = pieces[0];
  const fc = model.materials.find((m) => m.id === first.material)?.fc;
  if (!fc || depth <= 0 || depth >= 1e3 * first.thickness || !pieces.every(({ shell }) => shell.material === first.material
    && Math.abs(shell.thickness - first.thickness) < EPS && Math.abs((shell.midOffset ?? 0) - (first.midOffset ?? 0)) < EPS)) return undefined;
  const loads = (model.shellLoads ?? []).filter((l) => unique.has(l.shell));
  if (loads.some((l) => l.dir !== 'GZ')) return undefined;
  const byShell = new Map(pieces.map((p) => [p.shell.id, p]));
  const checks = [];
  for (const combo of model.combos.filter((c) => c.kind === 'strength')) {
    const r = analysis.combos[combo.id];
    if (!r) return undefined;
    const demand = { shear: 0, mx: 0, my: 0 };
    for (const item of axes) {
      if (!item) return undefined;
      const e = r.end[item.m.id];
      if (!e) return undefined;
      const f = toGlobal(item.axis.R, e);
      // The solver reports actions on the frame; reverse them for actions on the floor.
      demand.shear -= f[item.offset + 2];
      demand.mx -= f[item.offset + 3];
      demand.my -= f[item.offset + 4];
    }
    const fromColumns = { ...demand };
    for (const load of loads) {
      const p = byShell.get(load.shell)!;
      const f = (combo.factors[load.case] ?? 0) * load.pressure * p.area;
      demand.shear += f;
      demand.mx += f * (p.y0 + p.y1) / 2;
      demand.my -= f * (p.x0 + p.x1) / 2;
    }
    const input: PunchingInput = { width: width * 1e3, length: length * 1e3, depth, fc, location: 'interior', demand };
    const check = checkPunching(input);
    if (check) checks.push({ combo: combo.id, input, check, fromColumns, joint: node.id });
  }
  return checks.reduce<typeof checks[number] | undefined>((best, next) => !best || next.check.ratio > best.check.ratio ? next : best, undefined);
}
