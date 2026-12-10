import { describe, expect, it } from 'vitest';
import { analyze, applyOps, defaultBuilding, emptyBuilding, equilibriumChecks, generateBuilding, type Op, type ShellWall } from '../src';

const wall: ShellWall = { id: 'W-X', axis: 'X', at: 0, start: 0, end: 4, z0: 0, z1: 3.5, thickness: 0.25, size: 1.1, material: 'C', fixedBase: true };
const shellWall = (item: ShellWall): Op => ({ op: 'shellWall', id: item.id, wall: item });

describe('wall and core mesh', () => {
  it('transfers weight and in-plane lateral force through the wall to the modeled base', () => {
    const base = generateBuilding(emptyBuilding);
    const concrete = base.materials.find((m) => m.fc !== undefined)!;
    const { model, warnings } = applyOps(base, [shellWall({ ...wall, material: concrete.id })]);
    expect(warnings).toEqual([]);
    expect(model.members).toEqual([]);
    expect(model.shells?.length).toBe(16);
    const top = model.nodes.find((node) => node.x === 4 && node.z === 3.5)!;
    model.cases.push({ id: 'WX', name: 'Wind', kind: 'wind', selfWeight: 0 });
    model.nodalLoads.push({ node: top.id, case: 'WX', F: [35, 0, 0, 0, 0, 0] });
    const result = analyze(model);
    expect(model.nodes.length).toBe(25);
    expect(Object.values(result.cases.DL.reactions).reduce((sum, r) => sum + r[2], 0))
      .toBeCloseTo(4 * 3.5 * 0.25 * concrete.gamma, 8);
    expect(Object.values(result.cases.WX.reactions).reduce((sum, r) => sum + r[0], 0)).toBeCloseTo(-35, 8);
    expect(Object.values(result.cases.WX.shells!).some((force) => Math.abs(force[2]) > 1)).toBe(true);
    expect(equilibriumChecks(model, result).every((check) => check.ok)).toBe(true);
  });

  it('shares every core seam and floor joint even when Shell mesh sizes differ', () => {
    const base = generateBuilding({ ...defaultBuilding, xSpans: [4], ySpans: [4], storyHeights: [3.5],
      cantilever: { xNeg: 0, xPos: 0, yNeg: 0, yPos: 0 } });
    const material = base.materials.find((m) => m.fc !== undefined)!.id;
    const floor = base.meta!.slabs![0].id;
    const { model, warnings } = applyOps(base, [
      shellWall({ ...wall, material, at: 4 }),
      shellWall({ ...wall, material, id: 'W-Y', axis: 'Y', at: 4, size: 0.74 }),
      { op: 'slabMesh', ids: [floor], mesh: { size: 0.82, refine: true } },
    ]);
    expect(warnings).toEqual([]);
    const byId = new Map(model.nodes.map((node) => [node.id, node]));
    const on = (panel: string, test: (node: typeof model.nodes[number]) => boolean) => [...new Set(
      model.shells!.filter((s) => s.panel === panel).flatMap((s) => s.nodes).filter((id) => test(byId.get(id)!)),
    )].sort();
    const common = (node: typeof model.nodes[number]) => node.x === 4 && node.y === 4;
    expect(on('W-X', common)).toEqual(on('W-Y', common));
    const top = (node: typeof model.nodes[number]) => node.y === 4 && node.z === 3.5;
    expect(on('W-X', top)).toEqual(on(floor, top));
    const roofBeam = model.members.filter((m) => m.kind === 'beam' && top(byId.get(m.i)!) && top(byId.get(m.j)!));
    expect(new Set(roofBeam.flatMap((m) => [m.i, m.j]))).toEqual(new Set(on('W-X', top)));
    expect(equilibriumChecks(model, analyze(model, undefined, { solver: 'sparse' })).every((check) => check.ok)).toBe(true);
  });

  it('rejects overlapping coplanar walls without inserting duplicate stiffness', () => {
    const base = generateBuilding(emptyBuilding);
    const material = base.materials[0].id;
    const { model, warnings } = applyOps(base, [shellWall({ ...wall, material }), shellWall({ ...wall, id: 'W2', material, start: 2, end: 6 })]);
    expect(warnings.join('\n')).toContain('ซ้อนกัน');
    expect(model.shells).toBeUndefined();
    expect(() => analyze(model)).toThrow(/ซ้อนกัน/);
  });
});
