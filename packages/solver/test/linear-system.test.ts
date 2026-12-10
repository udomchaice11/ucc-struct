import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyze, applyOps, benchmarks, defaultBuilding, floorModel, generateBuilding, ModelError, relErr, SparseLdl, wasmAmdOrdering, wasmSparseKernel } from '../src';

const wasm = new WebAssembly.Module(readFileSync(new URL('../wasm/sparse-kernel.wasm', import.meta.url)));
const wasmKernel = wasmSparseKernel(wasm);
const amd = wasmAmdOrdering(new WebAssembly.Module(readFileSync(new URL('../wasm/sparse-amd.wasm', import.meta.url))));

describe('sparse linear system', () => {
  it('solves several loads across an irregular sparsity pattern', () => {
    const n = 15;
    const a = Array.from({ length: n }, () => new Float64Array(n));
    const k = new SparseLdl(n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i <= j; i++) {
        if (i === j) a[i][j] = 12;
        else if ((i * 7 + j * 5) % 9 < 2) a[i][j] = a[j][i] = (i + j) % 3 - 1.7;
        if (a[i][j]) k.add(j, i, a[i][j]);
      }
    }
    k.factor();
    for (const multiplier of [1, -2, 0.5]) {
      const x = Array.from({ length: n }, (_, i) => multiplier * (i - 3) / 6);
      const rhs = Float64Array.from(a, (row) => row.reduce((sum, entry, j) => sum + entry * x[j], 0));
      k.solve(rhs);
      rhs.forEach((value, i) => expect(value).toBeCloseTo(x[i], 11));
    }
  });

  it.each(benchmarks)('matches the analytical benchmark $id using WASM and AMD', (benchmark) => {
    for (const { computed, expected, label } of benchmark.run({ solver: 'sparse', sparseKernel: wasmKernel, sparseOrder: amd })) {
      expect(relErr(computed, expected), label).toBeLessThan(1e-4);
    }
  });

  it('reports a joint or diaphragm when a frame has a mechanism', () => {
    const model = generateBuilding(defaultBuilding);
    model.supports = [];
    for (const solver of ['skyline', 'sparse'] as const) {
      try {
        analyze(model, undefined, { solver });
        throw new Error('Expected unstable structure');
      } catch (error) {
        expect(error).toBeInstanceOf(ModelError);
        expect((error as ModelError).location).toBeDefined();
      }
    }
  });

  it('matches Skyline for every frame load case and combination with offsets and releases', () => {
    const base = generateBuilding(defaultBuilding);
    const beams = base.members.filter((element) => element.kind === 'beam');
    const { model } = applyOps(base, [
      { op: 'drop', members: [beams[0].id], dz: 0.12 },
      { op: 'release', members: [beams[1].id], end: 'j', dofs: ['M3'], on: true },
    ]);
    const level = model.meta!.stories![1].z;
    for (const frame of [model, floorModel(model, level)]) {
      const skyline = analyze(frame);
      const variants = [
        analyze(frame, undefined, { solver: 'sparse' }),
        analyze(frame, undefined, { solver: 'sparse', sparseKernel: wasmKernel }),
        analyze(frame, undefined, { solver: 'sparse', sparseKernel: wasmKernel, sparseOrder: amd }),
      ];
      expect(variants[1].stats.kernel).toBe('wasm');
      expect(variants[2].stats.ordering).toBe('amd');
      const compare = (actual: ArrayLike<number>, reference: ArrayLike<number>) => {
        expect(actual.length).toBe(reference.length);
        let error = 0;
        for (let i = 0; i < reference.length; i++) error = Math.max(error, Math.abs(actual[i] - reference[i]) / Math.max(1, Math.abs(reference[i])));
        expect(error).toBeLessThan(1e-7);
      };
      for (const sparse of variants) for (const key of ['cases', 'combos'] as const) {
        for (const id of Object.keys(skyline[key])) {
          const ref = skyline[key][id], result = sparse[key][id];
          compare(result.disp, ref.disp);
          for (const member of Object.keys(ref.end)) compare(result.end[member], ref.end[member]);
          for (const node of Object.keys(ref.reactions)) compare(result.reactions[node], ref.reactions[node]);
        }
      }
    }
  });
});
