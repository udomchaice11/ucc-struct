import type { Vec3 } from './frame';
import type { Material, NodeDef, ShellForces } from './types';

const SIZE = 24;
const GAUSS = 1 / Math.sqrt(3);
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
const subtract = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
};
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];
const unit = (v: Vec3): Vec3 => {
  const length = Math.hypot(...v);
  if (length < 1e-10) throw new Error('ขอบแผง Shell มีความยาวเป็นศูนย์หรืออยู่ในแนวเส้นตรง');
  return [v[0] / length, v[1] / length, v[2] / length];
};

function bilinear(xi: number, eta: number) {
  return {
    N: CORNERS.map(([a, b]) => (1 + a * xi) * (1 + b * eta) / 4),
    dXi: CORNERS.map(([a, b]) => a * (1 + b * eta) / 4),
    dEta: CORNERS.map(([a, b]) => b * (1 + a * xi) / 4),
  };
}

/** Flat MITC4 shell, with membrane, bending and an energy penalty for the drilling rotation. */
export function prepareShell(nodes: [NodeDef, NodeDef, NodeDef, NodeDef], material: Material, thickness: number, midOffset = 0, winkler = 0) {
  const { E, G, gamma } = material;
  const nu = E / (2 * G) - 1;
  if (![E, G, gamma, thickness, nu, midOffset].every(Number.isFinite) || E <= 0 || G <= 0 || gamma < 0 || thickness <= 0 || nu <= -1 || nu >= 0.5) {
    throw new Error('ตรวจ E, G, น้ำหนักจำเพาะ และความหนาของ Shell');
  }
  const points = nodes.map(({ x, y, z }): Vec3 => [x, y, z]);
  if (points.some((point) => point.some((x) => !Number.isFinite(x)))) throw new Error('พิกัดของแผง Shell ต้องเป็นตัวเลขจำกัด');
  if (!Number.isFinite(winkler) || winkler < 0) throw new Error('ความแข็งดิน Winkler ต้องเป็นตัวเลขตั้งแต่ศูนย์ขึ้นไป');
  const local = points.map((point) => subtract(point, points[0]));
  const e1 = unit(local[1]), normal = unit(cross(e1, local[3])), e2 = cross(normal, e1);
  const scale = Math.max(...local.map((point) => Math.hypot(...point)));
  if (local.some((point) => Math.abs(dot(point, normal)) > 1e-8 * scale)) throw new Error('จุดต่อทั้งสี่ของแผง Shell ต้องอยู่ในระนาบเดียวกัน');
  const X = local.map((point) => dot(point, e1)), Y = local.map((point) => dot(point, e2));
  const basis = [e1, e2, normal];
  const t = thickness;
  const membrane = E * t / (1 - nu * nu);
  const bending = membrane * t * t / 12;
  const shear = (5 / 6) * G * t;
  const drill = 1e-4 * G * t;

  const geometryAt = (xi: number, eta: number) => {
    const { N, dXi, dEta } = bilinear(xi, eta);
    const xx = dot(X, dXi), yx = dot(Y, dXi), xe = dot(X, dEta), ye = dot(Y, dEta);
    const det = xx * ye - xe * yx;
    if (det <= 1e-10 * scale * scale) throw new Error('แผง Shell ต้องเป็นสี่เหลี่ยมนูนและเรียงจุดต่อตามขอบ');
    return { N, dXi, dEta, xx, yx, xe, ye, det };
  };
  for (const [xi, eta] of CORNERS) geometryAt(xi, eta);

  // The four tying points interpolate covariant shear and avoid thin-plate shear locking.
  const shearAt = (xi: number, eta: number, dir: 'xi' | 'eta') => {
    const g = geometryAt(xi, eta);
    const row = new Float64Array(SIZE);
    for (let i = 0; i < 4; i++) {
      const j = 6 * i;
      row[j + 2] = dir === 'xi' ? g.dXi[i] : g.dEta[i];
      row[j + 3] = -g.N[i] * (dir === 'xi' ? g.yx : g.ye);
      row[j + 4] = g.N[i] * (dir === 'xi' ? g.xx : g.xe);
    }
    return row;
  };
  const bottom = shearAt(0, -1, 'xi'), top = shearAt(0, 1, 'xi');
  const left = shearAt(-1, 0, 'eta'), right = shearAt(1, 0, 'eta');

  const world = (row: Float64Array) => {
    const result = new Float64Array(SIZE);
    for (let offset = 0; offset < SIZE; offset += 3) {
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) result[offset + i] += row[offset + j] * basis[j][i];
    }
    return result;
  };
  const at = (xi: number, eta: number) => {
    const { N, dXi, dEta, xx, yx, xe, ye, det } = geometryAt(xi, eta);
    const rows = Array.from({ length: 9 }, () => new Float64Array(SIZE));
    const [ex, ey, exy, bx, by, bxy, sx, sy, rz] = rows;
    for (let i = 0; i < 4; i++) {
      const j = 6 * i, x = (ye * dXi[i] - yx * dEta[i]) / det, y = (-xe * dXi[i] + xx * dEta[i]) / det;
      ex[j] = x; ey[j + 1] = y; exy[j] = y; exy[j + 1] = x;
      bx[j + 4] = x; by[j + 3] = -y; bxy[j + 3] = -x; bxy[j + 4] = y;
      rz[j] = y / 2; rz[j + 1] = -x / 2; rz[j + 5] = N[i];
    }
    for (let i = 0; i < SIZE; i++) {
      ex[i] += midOffset * bx[i]; ey[i] += midOffset * by[i]; exy[i] += midOffset * bxy[i];
      const sxParent = ((1 - eta) * bottom[i] + (1 + eta) * top[i]) / 2;
      const syParent = ((1 - xi) * left[i] + (1 + xi) * right[i]) / 2;
      sx[i] = (ye * sxParent - yx * syParent) / det;
      sy[i] = (-xe * sxParent + xx * syParent) / det;
    }
    return { rows: rows.map(world), N, det };
  };

  const weights = new Float64Array(4);
  const stiffness = new Float64Array(SIZE * SIZE);
  const ground = winkler ? new Float64Array(16) : undefined;
  const ratio = (1 - nu) / 2;
  for (const xi of [-GAUSS, GAUSS]) for (const eta of [-GAUSS, GAUSS]) {
    const { N, det, rows: [ex, ey, exy, bx, by, bxy, sx, sy, rz] } = at(xi, eta);
    for (let i = 0; i < 4; i++) weights[i] += det * N[i];
    if (ground) for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const k = det * winkler * N[i] * N[j];
      ground[i * 4 + j] += k;
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) stiffness[(i * 6 + a) * SIZE + j * 6 + b] += k * normal[a] * normal[b];
    }
    for (let i = 0; i < SIZE; i++) for (let j = 0; j <= i; j++) {
      const km = ex[i] * (ex[j] + nu * ey[j]) + ey[i] * (ey[j] + nu * ex[j]) + ratio * exy[i] * exy[j];
      const kb = bx[i] * (bx[j] + nu * by[j]) + by[i] * (by[j] + nu * bx[j]) + ratio * bxy[i] * bxy[j];
      const v = det * (membrane * km + bending * kb + shear * (sx[i] * sx[j] + sy[i] * sy[j]) + drill * rz[i] * rz[j]);
      stiffness[i * SIZE + j] += v;
      if (i !== j) stiffness[j * SIZE + i] += v;
    }
  }
  const centre = at(0, 0).rows;
  return {
    stiffness, weights, normal, ground, weightPerArea: gamma * t,
    forces(displacement: Float64Array): ShellForces {
      const [ex, ey, exy, bx, by, bxy, sx, sy] = centre.map((row) => dot(row, displacement));
      return [
        membrane * (ex + nu * ey), membrane * (ey + nu * ex), membrane * ratio * exy,
        bending * (bx + nu * by), bending * (by + nu * bx), bending * ratio * bxy,
        shear * sx, shear * sy,
      ];
    },
  };
}
