/** Small-displacement initial-stress stiffness for a prismatic 3D frame element.
 * Axial tension is positive. The cubic bending interpolation captures chord and member curvature effects.
 */
export function frameWithGeometricStiffness(elastic: Float64Array, length: number, axial: number): Float64Array {
  const result = elastic.slice();
  const L = length, LL = L * L;
  const stiffness = [
    [36, 3 * L, -36, 3 * L],
    [3 * L, 4 * LL, -3 * L, -LL],
    [-36, -3 * L, 36, -3 * L],
    [3 * L, -LL, -3 * L, 4 * LL],
  ];
  const factor = axial / (30 * L);
  for (const [dofs, signs] of [
    [[1, 5, 7, 11], [1, 1, 1, 1]],
    [[2, 4, 8, 10], [1, -1, 1, -1]],
  ]) for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    result[dofs[i] * 12 + dofs[j]] += factor * signs[i] * signs[j] * stiffness[i][j];
  }
  return result;
}
