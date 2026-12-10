import { expect, it } from 'vitest';
import { floorShellSectionCut, type LoadResult, type Model, type ShellForces } from '../src';

it('integrates signed independent shell components over the actual strip width', () => {
  const nodes: Model['nodes'] = [];
  for (let y = 0; y <= 2; y++) for (let x = 0; x <= 2; x++) nodes.push({ id: `${x},${y}`, x, y, z: 3 });
  const shells: NonNullable<Model['shells']> = [];
  const forces: NonNullable<LoadResult['shells']> = {};
  const values: ShellForces = [2, 3, -4, 5, -6, 7, 8, -9];
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
    const id = `${x}-${y}`;
    shells.push({ id, material: 'C', thickness: 0.15,
      nodes: [`${x},${y}`, `${x + 1},${y}`, `${x + 1},${y + 1}`, `${x},${y + 1}`] });
    forces[id] = x === 0 ? values : values.map((n) => n * 2) as ShellForces;
  }
  const model = { nodes, shells } as Model;
  const result = { shells: forces } as LoadResult;
  expect(floorShellSectionCut(model, result, { axis: 'X', at: 0.75, level: 3, from: 0.25, to: 1.75 }))
    .toEqual({ width: 1.5, axial: 3, inPlaneShear: -6, transverseShear: 12, bending: 7.5, twisting: 10.5 });
  expect(floorShellSectionCut(model, result, { axis: 'X', at: 1, level: 3, from: -1, to: 3 }))
    .toEqual({ width: 2, axial: 8, inPlaneShear: -16, transverseShear: 32, bending: 20, twisting: 28 });
  expect(floorShellSectionCut(model, result, { axis: 'Y', at: 1, level: 3, from: 0, to: 2 }))
    .toEqual({ width: 2, axial: 9, inPlaneShear: -12, transverseShear: -27, bending: -18, twisting: 21 });
  expect(floorShellSectionCut(model, result, { axis: 'Y', at: 1, level: 4, from: 0, to: 2 })).toBeNull();
});
