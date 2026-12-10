import { SingularError } from './skyline';
import type { SparseKernel, SparseOrdering } from './linearSystem';

type SparseWasm = WebAssembly.Exports & {
  memory: WebAssembly.Memory;
  __heap_base: WebAssembly.Global;
  factor: (
    n: number, ap: number, ai: number, ax: number, parent: number, lp: number,
    li: number, lx: number, diagonal: number, flag: number, count: number, path: number,
    pattern: number, work: number,
  ) => number;
  solve: (n: number, lp: number, li: number, lx: number, diagonal: number, rhs: number) => void;
};

export function wasmSparseKernel(module: WebAssembly.Module): SparseKernel {
  return (input) => {
    const { n, colPtr, row, value, parent, factorPtr } = input;
    const wasm = new WebAssembly.Instance(module).exports as SparseWasm;
    let offset = Number(wasm.__heap_base.value);
    const reserve = (length: number, bytes = 4) => {
      const start = Math.ceil(offset / bytes) * bytes;
      offset = start + length * bytes;
      return start;
    };

    const ap = reserve(colPtr.length), ai = reserve(row.length), ax = reserve(value.length, 8);
    const tree = reserve(n), lp = reserve(factorPtr.length);
    const nonzeros = factorPtr[n];
    const li = reserve(nonzeros), lx = reserve(nonzeros, 8), diagonal = reserve(n, 8);
    const flag = reserve(n), count = reserve(n), path = reserve(n), pattern = reserve(n);
    const work = reserve(n, 8), rhs = reserve(n, 8);
    const needed = Math.ceil((offset - wasm.memory.buffer.byteLength) / 65536);
    if (needed > 0) wasm.memory.grow(needed);
    const memory = wasm.memory.buffer;
    new Int32Array(memory, ap, colPtr.length).set(colPtr);
    new Int32Array(memory, ai, row.length).set(row);
    new Float64Array(memory, ax, value.length).set(value);
    new Int32Array(memory, tree, parent.length).set(parent);
    new Int32Array(memory, lp, factorPtr.length).set(factorPtr);

    const pivot = wasm.factor(n, ap, ai, ax, tree, lp, li, lx, diagonal, flag, count, path, pattern, work);
    if (pivot !== n) throw new SingularError(pivot, `stiffness matrix is singular at equation ${pivot}`);
    const buffer = new Float64Array(memory, rhs, n);
    return (load) => {
      buffer.set(load);
      wasm.solve(n, lp, li, lx, diagonal, rhs);
      load.set(buffer);
      return load;
    };
  };
}

type AmdWasm = WebAssembly.Exports & {
  memory: WebAssembly.Memory;
  _initialize: () => void;
  malloc: (bytes: number) => number;
  free: (ptr: number) => void;
  amd_order: (n: number, ap: number, ai: number, permutation: number, control: number, info: number) => number;
};

export function wasmAmdOrdering(module: WebAssembly.Module): SparseOrdering {
  return ({ n, colPtr, row }) => {
    let wasm: AmdWasm;
    wasm = new WebAssembly.Instance(module, {
      wasi_snapshot_preview1: {
        // The reactor's C allocator asks WASI to seed its internal state.
        random_get: (ptr: number, length: number) => {
          globalThis.crypto.getRandomValues(new Uint8Array(wasm.memory.buffer, ptr, length));
          return 0;
        },
      },
    }).exports as AmdWasm;
    wasm._initialize();
    const ap = wasm.malloc(colPtr.byteLength), ai = wasm.malloc(row.byteLength), order = wasm.malloc(n * 4);
    if (!ap || !ai || !order) throw new Error('AMD: หน่วยความจำไม่พอสำหรับจัดลำดับสมการ');
    new Int32Array(wasm.memory.buffer, ap, colPtr.length).set(colPtr);
    new Int32Array(wasm.memory.buffer, ai, row.length).set(row);
    const result = wasm.amd_order(n, ap, ai, order, 0, 0);
    if (result < 0) throw new Error(`AMD: จัดลำดับสมการไม่สำเร็จ (${result})`);
    const permutation = new Int32Array(wasm.memory.buffer, order, n).slice();
    wasm.free(order);
    wasm.free(ai);
    wasm.free(ap);
    return permutation;
  };
}
