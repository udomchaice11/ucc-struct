import { describe, expect, it } from 'vitest';
import { analyze, equilibriumChecks, ModelError, relErr, type Model, type ShellDef } from '../src';
import { prepareShell } from '../src/shell';

const E = 25e6, nu = 0.2, G = E / (2 * (1 + nu));
const material = { id: 'C', name: 'Concrete elastic', E, G, gamma: 24 };
const t = 0.12, L = 4;

function plate(n: number): Model {
  const nodes = [], shells: ShellDef[] = [];
  const id = (x: number, y: number) => `J${x}-${y}`;
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) {
    nodes.push({ id: id(x, y), x: L * x / n, y: L * y / n, z: 0 });
    if (x < n && y < n) shells.push({
      id: `S${x}-${y}`, nodes: [id(x, y), id(x + 1, y), id(x + 1, y + 1), id(x, y + 1)], material: 'C', thickness: t,
    });
  }
  return {
    version: 1, name: 'MITC4 plate', units: 'kN-m', nodes, shells, sections: [], members: [], materials: [material],
    supports: nodes.filter(({ x, y }) => x === 0 || x === L || y === 0 || y === L).map(({ id, x, y }) => ({
      node: id, fix: [x === 0 && y === 0, y === 0 && (x === 0 || x === L), true, false, false, false],
    })),
    cases: [{ id: 'P', kind: 'other', name: 'uniform pressure' }], nodalLoads: [], memberLoads: [], combos: [],
  };
}

describe('flat MITC4 shell', () => {
  it('reproduces constant membrane tension on a vertical wall and its in-plane Poisson contraction', () => {
    const m = plate(2);
    const N11 = 50;
    for (const node of m.nodes) { node.z = node.y; node.y = 0; }
    m.supports = m.nodes.map(({ id, x, z }) => ({
      node: id, fix: [x === 0, true, x === 0 && z === 0, true, false, true],
    }));
    m.nodalLoads = m.nodes.filter((n) => n.x === L).map(({ id, z }) => ({
      node: id, case: 'P', F: [N11 * L / (z === L / 2 ? 2 : 4), 0, 0, 0, 0, 0],
    }));
    const r = analyze(m).cases.P;
    for (const forces of Object.values(r.shells!)) {
      expect(forces[0]).toBeCloseTo(N11, 8);
      expect(forces[1]).toBeCloseTo(0, 8);
      expect(forces[2]).toBeCloseTo(0, 8);
    }
    const last = 6 * (m.nodes.length - 1);
    expect(r.disp[last]).toBeCloseTo(N11 * L / (E * t), 12);
    expect(r.disp[last + 2]).toBeCloseTo(-nu * N11 * L / (E * t), 12);
  });

  it('converges to the Navier centre deflection of a simply supported thin square plate', () => {
    const q = 0.05, thickness = 0.02;
    const D = E * thickness ** 3 / (12 * (1 - nu ** 2));
    const w = 0.00406235 * q * L ** 4 / D;
    const errors: number[] = [];
    for (const n of [4, 8, 16]) {
      const m = plate(n);
      m.shells!.forEach((shell) => { shell.thickness = thickness; });
      m.shellLoads = m.shells!.map(({ id }) => ({ case: 'P', shell: id, pressure: -q }));
      const r = analyze(m, undefined, { solver: 'sparse' }).cases.P;
      const centre = m.nodes.findIndex((x) => x.x === L / 2 && x.y === L / 2);
      errors.push(relErr(-r.disp[6 * centre + 2], w));
      expect(Object.values(r.reactions).reduce((sum, x) => sum + x[2], 0)).toBeCloseTo(q * L ** 2, 7);
    }
    expect(errors[1]).toBeLessThan(errors[0]);
    expect(errors[2]).toBeLessThan(errors[1]);
    expect(errors[2]).toBeLessThan(0.0025);
  });

  it('transfers distributed load and self-weight into the shared frame node and combines resultants', () => {
    const m = plate(2);
    const q = 4;
    const supports = m.nodes.filter((node) => node.x === 0);
    m.supports = supports.map(({ id }) => ({ node: id, fix: [true, true, true, true, true, true] }));
    m.nodes.push({ id: 'K', x: L, y: L / 2, z: -3 });
    m.supports.push({ node: 'K', fix: [true, true, true, true, true, true] });
    m.sections.push({ id: 'SEC', name: 'column', A: 0.1, I22: 0.0008, I33: 0.0008, J: 0.001 });
    m.members.push({ id: 'COLUMN', i: 'K', j: 'J2-1', material: 'C', section: 'SEC' });
    m.cases.push({ id: 'DL', name: 'self-weight', kind: 'dead', selfWeight: 1 });
    m.shellLoads = m.shells!.map(({ id }) => ({ case: 'P', shell: id, pressure: -q }));
    m.combos.push({ id: 'U', name: 'DL + 2P', factors: { DL: 1, P: 2 } });
    const result = analyze(m);
    expect(result.stats.shells).toBe(4);
    expect(result.cases.P.reactions.K[2]).toBeGreaterThan(0);
    const vertical = (c: 'DL' | 'P') => Object.values(result.cases[c].reactions).reduce((sum, x) => sum + x[2], 0);
    expect(vertical('DL')).toBeCloseTo(material.gamma * (L ** 2 * t + 0.1 * 3), 7);
    expect(vertical('P')).toBeCloseTo(q * L ** 2, 7);
    expect(equilibriumChecks(m, result).every((check) => check.ok)).toBe(true);
    for (let i = 0; i < 8; i++) {
      const id = 'S0-0';
      expect(result.combos.U.shells![id][i]).toBeCloseTo(result.cases.DL.shells![id][i] + 2 * result.cases.P.shells![id][i], 10);
    }
  });

  it('passes the rigid rotation patch on a skew element', () => {
    const coords = [[0, 0], [4, 0], [5, 2], [1, 3]];
    const nodes = coords.map(([x, y], i) => ({ id: `N${i}`, x, y, z: 0 })) as Parameters<typeof prepareShell>[0];
    const e = prepareShell(nodes, material, t);
    const angle = 0.003;
    const dofs = Float64Array.from(coords.flatMap(([x, y]) => [-angle * y, angle * x, 0, 0, 0, angle]));
    for (let row = 0; row < 24; row++) {
      const force = dofs.reduce((sum, u, column) => sum + u * e.stiffness[row * 24 + column], 0);
      expect(force).toBeCloseTo(0, 8);
    }
  });

  it('rejects warped elements with a joint location', () => {
    const m = plate(1);
    m.nodes[3].z = 0.25;
    expect(() => analyze(m)).toThrow(ModelError);
    expect(() => analyze(m)).toThrow(/S0-0.*ระนาบเดียวกัน/);
  });

  it('gives a uniformly loaded Winkler slab w=q/k and recovers its full soil reaction', () => {
    const m = plate(2), q = 12, k = 9000;
    m.supports = [
      { node: 'J0-0', fix: [true, true, false, false, false, false] },
      { node: 'J2-0', fix: [false, true, false, false, false, false] },
    ];
    for (const panel of m.shells!) panel.winkler = k;
    m.shellLoads = m.shells!.map(({ id }) => ({ case: 'P', shell: id, pressure: -q }));
    m.combos = [{ id: 'U', name: '2P', factors: { P: 2 } }];
    const r = analyze(m);
    for (let i = 0; i < m.nodes.length; i++) expect(r.cases.P.disp[i * 6 + 2]).toBeCloseTo(-q / k, 12);
    const total = (loads: Record<string, number[]>) => Object.values(loads).reduce((sum, force) => sum + force[2], 0);
    expect(total(r.cases.P.groundReactions!)).toBeCloseTo(q * L ** 2, 7);
    expect(total(r.combos.U.groundReactions!)).toBeCloseTo(2 * q * L ** 2, 7);
    expect(equilibriumChecks(m, r).every((check) => check.ok)).toBe(true);
  });
});
