import { readFileSync } from 'node:fs';
import { arch, platform, release } from 'node:os';
import { analyze, defaultBuilding, generateBuilding, memberStations, slabLoadForCase, wasmAmdOrdering, wasmSparseKernel } from '../src';

const target = Number(process.argv[2] ?? 1000);
const backend = process.argv[3] ?? 'skyline';
const modeCount = Number(process.argv[4] ?? 0);
if (![1000, 3000, 6000, 30000].includes(target) || !['skyline', 'sparse', 'wasm', 'amd'].includes(backend)) {
  throw new Error('Choose 1000, 3000, 6000 or 30000 joints and skyline, sparse, wasm or amd.');
}
if (!Number.isInteger(modeCount) || modeCount < 0 || modeCount > 24) throw new Error('Choose 0–24 modes.');
const xLines = target === 30000 ? 20 : 10;
const yLines = target === 30000 ? 30 : 10;
const solver = backend === 'skyline' ? 'skyline' : 'sparse';
const sparseKernel = backend === 'wasm' || backend === 'amd'
  ? wasmSparseKernel(new WebAssembly.Module(readFileSync(new URL('../wasm/sparse-kernel.wasm', import.meta.url))))
  : undefined;
const sparseOrder = backend === 'amd'
  ? wasmAmdOrdering(new WebAssembly.Module(readFileSync(new URL('../wasm/sparse-amd.wasm', import.meta.url))))
  : undefined;

const model = generateBuilding({
  ...defaultBuilding,
  name: `Frame baseline ${target}`,
  xSpans: Array(xLines - 1).fill(6),
  ySpans: Array(yLines - 1).fill(5),
  storyHeights: Array(target / (xLines * yLines) - 1).fill(3.5),
  cantilever: { xNeg: 0, xPos: 0, yNeg: 0, yPos: 0 },
});
if (model.nodes.length !== target) throw new Error(`Expected ${target} joints, built ${model.nodes.length}.`);

const result = analyze(model, undefined, { solver, sparseKernel, sparseOrder, modal: modeCount ? { count: modeCount } : undefined });
const dead = result.cases.DL;
const nodes = new Map(model.nodes.map((node) => [node.id, node]));
const sections = new Map(model.sections.map((section) => [section.id, section]));
const materials = new Map(model.materials.map((material) => [material.id, material]));
// Independent weight takeoff for this unobstructed, prismatic, horizontal-floor fixture.
const frameWeight = model.members.reduce((total, member) => {
  const i = nodes.get(member.i)!, j = nodes.get(member.j)!;
  const length = Math.hypot(j.x - i.x, j.y - i.y, j.z - i.z);
  return total + length * sections.get(member.section)!.A * materials.get(member.material)!.gamma;
}, 0);
const slabWeight = (model.meta?.slabs ?? []).reduce((total, slab) =>
  total + (slab.x1 - slab.x0) * (slab.y1 - slab.y0) * slabLoadForCase(slab, 'DL'), 0);
const expectedFz = frameWeight + slabWeight;
const supportFz = Object.values(dead.reactions).reduce((total, reaction) => total + reaction[2], 0);
const relativeBalanceError = Math.abs(supportFz - expectedFz) / expectedFz;
if (!Number.isFinite(relativeBalanceError) || relativeBalanceError > 1e-6) {
  throw new Error(`Expected dead load ${expectedFz} kN, got base reactions ${supportFz} kN.`);
}

const beam = model.members.find((member) => member.kind === 'beam')!;
const stations = memberStations(model, result.combos.U2, beam.id, 21, false);
const windX = result.cases.WX.disp;
const peakWindUx = model.nodes.reduce((peak, _, i) => Math.max(peak, Math.abs(windX[6 * i])), 0);

process.stdout.write(JSON.stringify({
  runtime: { node: process.version, os: platform(), release: release(), arch: arch() },
  ...result.stats,
  cases: Object.keys(result.cases).length,
  combinations: Object.keys(result.combos).length,
  ...(result.modal ? { modal: {
    modes: result.modal.modes.length,
    iterations: result.modal.iterations,
    fundamentalPeriod: result.modal.modes[0].period,
    massRatio: [0, 1, 2].map((q) => result.modal!.modes.reduce((sum, mode) => sum + mode.massRatio[q], 0)),
  } } : {}),
  peakProcessRssMiB: process.resourceUsage().maxRSS / 1024,
  deadLoad: { expectedFz, supportFz, relativeBalanceError },
  comparisonPoints: {
    peakWindUxMm: peakWindUx * 1000,
    beam: beam.id,
    u2MidspanM3kNm: stations.M3[10],
  },
}) + '\n');
if (modeCount && result.modal?.modes.length !== modeCount) process.exitCode = 1;
