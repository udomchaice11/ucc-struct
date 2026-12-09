import { describe, expect, it } from 'vitest';
import { analyze, applyOps, defaultBuilding, designAll, generateBuilding, io } from '../src';

const base = generateBuilding({ ...defaultBuilding, xSpans: [6, 5], ySpans: [5], storyHeights: [3.5, 3.2] });
const { model } = applyOps(base, [
  { op: 'release', members: ['B-AB/1-2F'], end: 'j', dofs: ['M3'], on: true },
  { op: 'drop', members: ['B-BC/2-2F'], dz: 0.4 },
]);
const sumZ = (m: typeof model, c: string) => Object.values(analyze(m).cases[c].reactions).reduce((s, v) => s + v[2], 0);
const tip = (m: typeof model, c: string) => {
  const a = analyze(m).cases[c];
  return Math.max(...m.nodes.map((n, i) => Math.hypot(a.disp[i * 6], a.disp[i * 6 + 1], a.disp[i * 6 + 2])));
};

describe('import/export round trips keep the analysis', () => {
  it('SAP2000 .s2k', () => {
    const r = io.readS2K(io.writeS2K(model), 'm.s2k');
    expect(r.model.members.length).toBe(model.members.length);
    expect(r.model.nodes.length).toBe(model.nodes.length);
    for (const c of ['DL', 'SDL', 'LL', 'WX']) expect(sumZ(r.model, c)).toBeCloseTo(sumZ(model, c), 6);
    expect(tip(r.model, 'WX')).toBeCloseTo(tip(model, 'WX'), 9);
    expect(r.model.combos.length).toBe(model.combos.length);
    expect(r.model.members.filter((m) => m.offset).length).toBe(1);
  });
  it('reads SAP2000 units in kgf', () => {
    const txt = io.writeS2K(model).replace('CurrUnits="KN, m, C"', 'CurrUnits="Kgf, m, C"');
    const r = io.readS2K(txt);
    // every force value was written in kN but declared as kgf, so the loads shrink by g/1000
    expect(sumZ(r.model, 'LL') / sumZ(model, 'LL')).toBeCloseTo(0.00980665, 6);
  });
  it('ETABS .e2k', () => {
    const w = io.writeE2K(model);
    const r = io.readE2K(w.text, 'm.e2k');
    expect(r.model.members.length).toBe(model.members.length);
    for (const c of ['DL', 'SDL', 'LL']) expect(sumZ(r.model, c)).toBeCloseTo(sumZ(model, c), 6);
    expect(r.model.meta!.stories!.map((s) => s.name)).toEqual(model.meta!.stories!.map((s) => s.name));
  });
  it('midas .mgt', () => {
    const r = io.readMGT(io.writeMGT(model), 'm.mgt');
    expect(r.model.members.length).toBe(model.members.length);
    for (const c of ['DL', 'SDL', 'LL', 'WX']) expect(sumZ(r.model, c)).toBeCloseTo(sumZ(model, c), 6);
    expect(tip(r.model, 'WX')).toBeCloseTo(tip(model, 'WX'), 9);
    expect(r.model.members.filter((m) => m.releases?.j?.M3).length).toBe(1);
  });
  it('CSV member table', () => {
    const r = io.readMembersCSV(io.membersCSV(base), 'm.csv');
    expect(r.model.members.length).toBe(base.members.length);
    expect(r.model.supports.length).toBe(base.supports.length);
    // a dropped beam is written at its lowered position, so it frames into the columns lower down
    const d = io.readMembersCSV(io.membersCSV(model), 'd.csv');
    expect(d.model.members.length).toBe(model.members.length + 2);
    expect(() => analyze(d.model)).not.toThrow();
  });
  it('DXF lines', () => {
    const r = io.readDXF(io.writeDXF(model), 'm.dxf', { scale: 1 });
    expect(r.model.members.length).toBe(model.members.length);
    expect(r.model.members.filter((m) => m.kind === 'column').length).toBe(model.members.filter((m) => m.kind === 'column').length);
  });
  it('IFC solids come back as connected axes on the storey levels', () => {
    const clean = generateBuilding({ ...defaultBuilding, xSpans: [6, 5], ySpans: [5], storyHeights: [3.5, 3.2] });
    const txt = io.writeIFC(clean);
    expect(txt.startsWith('ISO-10303-21')).toBe(true);
    const r = io.readIFC(txt, 'm.ifc');
    expect(r.model.members.length).toBe(clean.members.length);
    expect(r.model.nodes.length).toBe(clean.nodes.length);
    expect(() => analyze(r.model)).not.toThrow();
    const lv = new Set(r.model.nodes.map((n) => Math.round(n.z * 100) / 100));
    expect([...lv].sort()).toEqual([0, 3.5, 6.7]);
  });
  it('COLLADA and plan DXF are written', () => {
    const dae = io.writeDAE(model);
    expect(dae).toContain('<COLLADA');
    expect((dae.match(/<triangles/g) ?? []).length).toBe(2);
    expect(io.writePlanDXF(model, 3.5)).toContain('COLUMNS');
  });
  it('dispatcher and design CSV', () => {
    expect(io.importModel('x.s2k', io.writeS2K(model)).model.members.length).toBe(model.members.length);
    expect(() => io.importModel('a.skp', '')).toThrow(/SketchUp/);
    const ds = designAll(model, analyze(model));
    expect(io.designCSV(ds).split('\n').length).toBeGreaterThan(model.members.length);
  });
});
