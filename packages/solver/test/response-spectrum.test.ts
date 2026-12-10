import { describe, expect, it } from 'vitest';
import { analyze, cqcCorrelation, defaultBuilding, dptSpectrumSa, generateBuilding, thaiResponseSpectrum, type ModalResult, type Model, type ThaiSeismicInput } from '../src';

const g = 9.80665;
const thai: ThaiSeismicInput = { Ss: 0.4, S1: 0.2, sds: 0.6, sd1: 0.3, site: 'D', Ie: 1, system: 'rc-imf' };
const model: Model = {
  version: 1, name: 'One-storey lateral oscillator', units: 'kN-m',
  meta: { stories: [{ name: 'Base', z: 0 }, { name: 'Roof', z: 3 }] },
  nodes: [{ id: 'A', x: 0, y: 0, z: 0 }, { id: 'B', x: 0, y: 0, z: 3 }],
  members: [{ id: 'C', i: 'A', j: 'B', kind: 'column', material: 'C', section: 'C' }],
  materials: [], sections: [], cases: [], nodalLoads: [], memberLoads: [], supports: [], combos: [],
};
const mass = 20;
function oscillator(period: number): ModalResult {
  const displacement = new Float64Array(12);
  displacement[6] = 1 / Math.sqrt(mass);
  return {
    totalMass: [mass, 0, 0], horizontalMass: mass, iterations: 1,
    modes: [{ period, frequency: 1 / period, participation: [Math.sqrt(mass), 0, 0], massRatio: [1, 0, 0], error: 0, displacement }],
  };
}

describe('DPT design spectra', () => {
  it('reads the distinct Bangkok short-period static and dynamic ordinates', () => {
    const inputs = { SDS: 0.191, SD1: 0.199, basinZone: 5 as const, damping: 5 as const };
    expect(dptSpectrumSa(inputs, 0.01, 'dynamic')).toBeCloseTo(0.075, 12);
    expect(dptSpectrumSa(inputs, 0.2, 'dynamic')).toBeCloseTo(0.128, 12);
    expect(dptSpectrumSa(inputs, 0.2, 'static')).toBeCloseTo(0.191, 12);
    expect(dptSpectrumSa({ ...inputs, damping: 2.5 }, 0.2, 'dynamic')).toBeCloseTo(0.148, 12);
    expect(dptSpectrumSa(inputs, 0.35, 'dynamic')).toBeCloseTo((0.128 + 0.191) / 2, 12);
    expect(dptSpectrumSa(inputs, 1, 'dynamic')).toBeCloseTo(0.199, 12);
    expect(dptSpectrumSa(inputs, 6, 'dynamic')).toBeCloseTo(0.028, 12);
    expect(dptSpectrumSa(inputs, 6.1, 'dynamic')).toBeUndefined();
  });

  it('reproduces the short-period ramp, plateau, and long-period part of figure 1.4-3', () => {
    const input = { SDS: 0.6, SD1: 0.3, damping: 5 as const };
    expect(dptSpectrumSa(input, 0, 'dynamic')).toBeCloseTo(0.24, 12);
    expect(dptSpectrumSa(input, 0.05, 'dynamic')).toBeCloseTo(0.42, 12);
    expect(dptSpectrumSa(input, 0.1, 'dynamic')).toBeCloseTo(0.6, 12);
    expect(dptSpectrumSa(input, 0.35, 'dynamic')).toBeCloseTo(0.6, 12);
    expect(dptSpectrumSa(input, 0.75, 'dynamic')).toBeCloseTo(0.4, 12);
    expect(dptSpectrumSa({ ...input, damping: 2.5 }, 0.05, 'dynamic')).toBeCloseTo(0.4728, 12);
    expect(dptSpectrumSa({ ...input, damping: 2.5 }, 0.75, 'dynamic')).toBeCloseTo(0.4 / 0.85, 12);
    expect(dptSpectrumSa({ ...input, SDS: 0.3, SD1: 0.5 }, 0.6, 'dynamic')).toBeCloseTo(0.4, 12);
    expect(dptSpectrumSa({ ...input, SDS: 0.3, SD1: 0.5 }, 0.1, 'dynamic')).toBeCloseTo(0.21, 12);
  });
});

describe('Thai modal response spectrum summary', () => {
  it('matches a one-degree-of-freedom oscillator and keeps the base force scale out of drift', () => {
    const T = 0.7;
    const { directions, method } = thaiResponseSpectrum(model, oscillator(T), thai);
    expect(method).toBe('SRSS');
    const x = directions[0];
    const Vt = mass * g * (0.3 / T) / 5;
    const V = mass * g * 0.6 / 5;
    const u = (0.3 / T) * g * (T / (2 * Math.PI)) ** 2 * 4.5 / 5;
    expect(x.modalBaseShear).toBeCloseTo(Vt, 11);
    expect(x.staticPeriod).toBeCloseTo(0.09, 11);
    expect(x.staticBaseShear).toBeCloseTo(V, 11);
    expect(x.scale).toBeCloseTo(0.85 * V / Vt, 11);
    expect(x.scaledBaseShear).toBeCloseTo(0.85 * V, 11);
    expect(x.storeys[1].displacement).toBeCloseTo(u, 11);
    expect(x.storeys[1].drift).toBeCloseTo(u, 11);
    expect(x.storeys[1].driftRatio).toBeCloseTo(u / 3, 11);
  });

  it('uses CQC for close modes and combines signed drifts before taking a peak', () => {
    const modal = oscillator(0.5);
    const first = modal.modes[0];
    const other = { ...first, displacement: first.displacement.map((v) => -v) };
    first.participation[0] = Math.sqrt(mass / 2);
    modal.modes.push(other);
    // Equal periods give full correlation. Opposite signed movements cancel for the two toy modal contributions.
    expect(cqcCorrelation(0.5, 0.5, 0.05)).toBeCloseTo(1, 12);
    expect(cqcCorrelation(0.5, 1, 0.05)).toBeCloseTo(cqcCorrelation(1, 0.5, 0.05), 12);
    expect(() => thaiResponseSpectrum(model, modal, thai, { combination: 'SRSS' })).toThrow(/4.2.3/);
    const result = thaiResponseSpectrum(model, modal, thai);
    expect(result.method).toBe('CQC');
    expect(result.directions[0].modalBaseShear).toBeCloseTo(mass * g * 0.6 / 5, 11);
    expect(result.directions[0].storeys[1].drift).toBeCloseTo(0, 11);
  });

  it('processes both horizontal directions of a solved diaphragm building', () => {
    const building = generateBuilding(defaultBuilding);
    const analysis = analyze(building, undefined, { modal: { count: 12 } });
    const result = thaiResponseSpectrum(building, analysis.modal!, thai);
    expect(result.directions.map(({ axis }) => axis)).toEqual(['X', 'Y']);
    for (const direction of result.directions) {
      expect(direction.massRatio).toBeGreaterThan(0.9);
      expect(direction.modalBaseShear).toBeGreaterThan(0);
      expect(direction.scaledBaseShear + 1e-8).toBeGreaterThanOrEqual(direction.minimumBaseShear);
      expect(direction.storeys.at(-1)!.drift).toBeGreaterThan(0);
    }
  });
});
