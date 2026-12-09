import { describe, expect, it } from 'vitest';
import { cutPanels, defaultPrecastWall, defaultStair, designPrecastWall, designStair } from '../src';

describe('precast wall', () => {
  it('cuts balanced panels that never pass through an opening', () => {
    const o = [{ x: 1.2, w: 0.9, sill: 0, h: 2.1 }, { x: 5.4, w: 1.2, sill: 0.9, h: 1.2 }];
    const { cuts, error } = cutPanels(8.4, 3.0, o, 0.4);
    expect(error).toBeUndefined();
    for (let k = 1; k < cuts.length; k++) expect(cuts[k] - cuts[k - 1]).toBeLessThanOrEqual(3.0 + 1e-9);
    for (const c of cuts.slice(1, -1)) for (const op of o) expect(c <= op.x - 0.4 + 1e-9 || c >= op.x + op.w + 0.4 - 1e-9).toBe(true);
  });
  it('designs every panel and the lower stories carry more axial load', () => {
    const r = designPrecastWall(defaultPrecastWall);
    const n = r.cuts.length - 1;
    expect(r.panels.length).toBe(n * defaultPrecastWall.storyHeights.length);
    const first = r.panels.filter((p) => p.story === 1).reduce((s, p) => s + p.Pu, 0);
    const top = r.panels.filter((p) => p.story === 4).reduce((s, p) => s + p.Pu, 0);
    expect(first).toBeGreaterThan(top * 2);
    expect(r.panels.every((p) => p.sleeves >= 2 && p.inserts >= 2)).toBe(true);
    // simplified wall method by hand for one solid panel: 0.65·0.55·f'c·Ag·[1 − (lc/32h)²]
    const p = r.panels.find((x) => x.openings.length === 0)!;
    const lc = 3000, h = 160;
    expect(p.phiPn).toBeCloseTo((0.65 * 0.55 * 35 * 160 * p.netWidth * 1000 * (1 - (lc / (32 * h)) ** 2)) / 1000, 6);
  });
  it('reports a wall that cannot be cut', () => {
    const r = designPrecastWall({ ...defaultPrecastWall, length: 6, maxPanelWidth: 2, openings: [{ x: 0.5, w: 5, sill: 0, h: 2 }] });
    expect(r.notes[0]).toMatch(/ตัดแผ่น/);
  });
});

describe('stair', () => {
  it('matches hand calculation of load and moment', () => {
    const r = designStair(defaultStair);
    const cos = 0.25 / Math.hypot(0.25, 0.17);
    const dl = 24 * (0.15 / cos + 0.085) + 1;
    expect(r.dl).toBeCloseTo(dl, 9);
    expect(r.Mu).toBeCloseTo(((1.2 * dl + 1.6 * 3) * 3.6 ** 2) / 8, 9);
    expect(r.main).toMatch(/^DB12 @ \d+ mm$/);
  });
});
