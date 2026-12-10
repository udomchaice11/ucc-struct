import { describe, expect, it } from 'vitest';
import { analyze, rectSection, type Model } from '../src';

const L = 6, E = 25e6, H = 13;
const sec = rectSection('S', 'Square', 0.3, 0.3);
const EI = E * sec.I33;
const critical = Math.PI ** 2 * EI / (4 * L ** 2);

function cantilever(segments: number, compression: number): Model {
  return {
    name: 'Beam-column', version: 1, units: 'kN-m',
    nodes: Array.from({ length: segments + 1 }, (_, k) => ({ id: String(k), x: 0, y: 0, z: k * L / segments })),
    members: Array.from({ length: segments }, (_, k) => ({ id: `C${k}`, i: String(k), j: String(k + 1), material: 'C', section: 'S', kind: 'column' })),
    sections: [sec], materials: [{ id: 'C', name: 'elastic', E, G: E / 2.4, gamma: 0 }],
    supports: [{ node: '0', fix: [true, true, true, true, true, true] }],
    cases: [{ id: 'P', name: 'Axial', kind: 'dead' }, { id: 'H', name: 'Lateral', kind: 'other' }],
    nodalLoads: [{ node: String(segments), case: 'P', F: [0, 0, -compression, 0, 0, 0] }, { node: String(segments), case: 'H', F: [H, 0, 0, 0, 0, 0] }],
    memberLoads: [], combos: [{ id: 'U', name: 'P + H', factors: { P: 1, H: 1 } }],
  };
}

describe('iterative second-order analysis', () => {
  it.each(['skyline', 'sparse'] as const)('matches a compressed cantilever including local curvature with %s', (solver) => {
    const P = 0.57 * critical, model = cantilever(12, P);
    const q = Math.sqrt(P / EI);
    const theory = H * (Math.tan(q * L) - q * L) / (P * q);
    const linear = analyze(model, undefined, { solver });
    const second = analyze(model, undefined, { solver, secondOrder: { source: 'combo', id: 'U' } });
    const dof = 12 * 6;
    expect(linear.combos.U.disp[dof]).toBeCloseTo(H * L ** 3 / (3 * EI), 9);
    expect(Math.abs(second.combos.U.disp[dof] / theory - 1)).toBeLessThan(1e-4);
    expect(second.secondOrder?.source).toBe('combo');
    expect(second.secondOrder!.iterations).toBeGreaterThan(1);
    expect(second.cases.H.disp[dof]).toBeCloseTo(linear.cases.H.disp[dof], 12);
    const base = second.combos.U.reactions['0'];
    expect(base[0]).toBeCloseTo(-H, 8);
    expect(base[2]).toBeCloseTo(P, 7);
    expect(Math.abs(base[4])).toBeCloseTo(H * L + P * second.combos.U.disp[dof], 5);
  });

  it('rejects a compressed cantilever above the Euler load', () => {
    const model = cantilever(9, 1.08 * critical);
    expect(() => analyze(model, undefined, { secondOrder: { source: 'combo', id: 'U' } })).toThrow(/P-Δ.*ไม่เสถียร/);
  });

  it('preserves tangent stiffness for a case without axial load', () => {
    const model = cantilever(3, 0);
    const second = analyze(model, undefined, { secondOrder: { source: 'case', id: 'H' } });
    expect(second.secondOrder?.iterations).toBe(1);
    expect(second.cases.H.disp[6 * 3]).toBeCloseTo(H * L ** 3 / (3 * EI), 9);
  });
});
