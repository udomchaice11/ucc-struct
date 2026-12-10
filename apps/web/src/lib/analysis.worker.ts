import { analyze, ModelError, wasmAmdOrdering, wasmSparseKernel, type AnalysisLocation, type AnalysisResult, type LinearSolver, type ModalOptions, type Model, type SecondOrderOptions } from '@udomstr/solver';

export type AnalysisJob = { model: Model; solver: LinearSolver; modal?: ModalOptions; secondOrder?: SecondOrderOptions };
export type AnalysisReply = { ok: true; a: AnalysisResult } | { ok: false; error: string; location?: AnalysisLocation };
export type AnalysisMessage = { type: 'log'; message: string } | { type: 'done'; reply: AnalysisReply };

function resultBuffers(result: AnalysisResult): ArrayBuffer[] {
  const buffers = new Set<ArrayBuffer>();
  const use = (values: Float64Array) => { if (values.buffer instanceof ArrayBuffer) buffers.add(values.buffer); };
  for (const load of [...Object.values(result.cases), ...Object.values(result.combos)]) {
    use(load.disp);
    Object.values(load.end).forEach(use);
    Object.values(load.local).forEach(use);
  }
  for (const mode of result.modal?.modes ?? []) use(mode.displacement);
  for (const analysis of Object.values(result.eccentricModal ?? {})) for (const mode of analysis.modes) use(mode.displacement);
  return [...buffers];
}

async function loadModule(url: URL): Promise<WebAssembly.Module> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`WASM HTTP ${response.status}`);
  return WebAssembly.compile(await response.arrayBuffer());
}

self.onmessage = async ({ data }: MessageEvent<AnalysisJob>) => {
  const log = (message: string) => self.postMessage({ type: 'log', message } satisfies AnalysisMessage);
  try {
    let sparseKernel;
    let sparseOrder;
    if (data.solver === 'sparse') {
      const [kernel, ordering] = await Promise.allSettled([
        loadModule(new URL('../../../../packages/solver/wasm/sparse-kernel.wasm', import.meta.url)),
        loadModule(new URL('../../../../packages/solver/wasm/sparse-amd.wasm', import.meta.url)),
      ]);
      if (kernel.status === 'fulfilled') sparseKernel = wasmSparseKernel(kernel.value);
      else log('เริ่ม WASM ไม่ได้ · ใช้ Sparse LDLᵀ แบบ JavaScript ในรอบนี้');
      if (ordering.status === 'fulfilled' && typeof globalThis.crypto !== 'undefined') sparseOrder = wasmAmdOrdering(ordering.value);
      else log('เริ่ม AMD ไม่ได้ · จัดลำดับด้วย Reverse Cuthill–McKee ในรอบนี้');
    }
    const a = analyze(data.model, log, { solver: data.solver, sparseKernel, sparseOrder, modal: data.modal, secondOrder: data.secondOrder });
    self.postMessage({ type: 'done', reply: { ok: true, a } } satisfies AnalysisMessage, { transfer: resultBuffers(a) });
  } catch (error) {
    const reply: AnalysisReply = {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      location: error instanceof ModelError ? error.location : undefined,
    };
    self.postMessage({ type: 'done', reply } satisfies AnalysisMessage);
  }
};
