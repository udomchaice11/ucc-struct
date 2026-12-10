import type { CfdWindSummary } from './windCfd';

// UCC STRUCT model schema v1 — units: kN, m, kPa (kN/m²)
// Global axes: X, Y horizontal, Z up.
// Member local axes: 1 along member (i → j), 2 "up" (global Z projected; global X for vertical members), 3 = 1 × 2.

export type DOF6 = [number, number, number, number, number, number];
export type Fix6 = [boolean, boolean, boolean, boolean, boolean, boolean];

export interface NodeDef {
  id: string;
  x: number;
  y: number;
  z: number;
}

export interface Material {
  id: string;
  name: string;
  /** Young's modulus, kPa */
  E: number;
  /** Shear modulus, kPa */
  G: number;
  /** Unit weight, kN/m³ */
  gamma: number;
  /** Concrete strength f'c, MPa (concrete only) */
  fc?: number;
  /** Main rebar yield fy, MPa */
  fy?: number;
  /** Stirrup / tie yield fys, MPa */
  fys?: number;
}

export interface Section {
  id: string;
  name: string;
  /** Area, m² */
  A: number;
  /** Moment of inertia about local 3 (bending in 1-2 plane), m⁴ */
  I33: number;
  /** Moment of inertia about local 2 (bending in 1-3 plane), m⁴ */
  I22: number;
  /** Torsion constant, m⁴ */
  J: number;
  shape?: { kind: 'rect'; b: number; h: number }
    | { kind: 'tee'; b: number; h: number; bf: number; tf: number; centroid: number };
}

export type MemberKind = 'beam' | 'column' | 'brace';

export interface Release {
  /** Torsion about local 1 */
  T?: boolean;
  /** Moment about local 2 */
  M2?: boolean;
  /** Moment about local 3 */
  M3?: boolean;
}

export interface MemberDef {
  id: string;
  /** Editable frame id when this segment came from a conforming shell mesh. */
  meshParent?: string;
  name?: string;
  i: string;
  j: string;
  section: string;
  material: string;
  kind?: MemberKind;
  /** Rotation of local 2/3 axes about local 1, degrees */
  angle?: number;
  releases?: { i?: Release; j?: Release };
  /** Display only: beam top sits above the slab (upturned beam) */
  upturn?: boolean;
  /**
   * Rigid end offsets, global m: the flexible member runs from node i + offset.i to node j + offset.j
   * and is tied to its nodes by rigid links (used for dropped beams and rigid zones).
   */
  offset?: { i?: [number, number, number]; j?: [number, number, number] };
  /** Display colour chosen by the user, #rrggbb */
  color?: string;
}

export interface SupportDef {
  node: string;
  /** Restrained DOFs: UX, UY, UZ, RX, RY, RZ */
  fix: Fix6;
  /** Diagonal, bilateral springs in global UX, UY, UZ (kN/m), RX, RY, RZ (kN·m/rad). */
  spring?: DOF6;
}

export interface ShellDef {
  id: string;
  /** Four distinct corners in perimeter order. Axes 1 and 3 follow the first edge and normal. */
  nodes: [string, string, string, string];
  material: string;
  /** Thickness in metres. */
  thickness: number;
  /** User slab or wall id for generated elements. */
  panel?: string;
  /** Generated slabs specify their gravity in surface load cases. */
  selfWeight?: false;
  /** Offset of the neutral plane along local axis 3 from the joint reference plane (m). */
  midOffset?: number;
  /** Bilateral Winkler modulus along the shell normal (kN/m³). */
  winkler?: number;
}

export interface ShellLoad {
  case: string;
  shell: string;
  /** Uniform pressure in kN/m² along the shell normal; use GZ for vertical loading. */
  pressure: number;
  dir?: 'normal' | 'GZ';
}

export interface ShellWall {
  id: string;
  /** Global plan axis along the wall. 'at' is the coordinate on the perpendicular axis. */
  axis: 'X' | 'Y';
  at: number;
  start: number;
  end: number;
  z0: number;
  z1: number;
  material: string;
  thickness: number;
  size: number;
  /** Clamp all wall joints at z0. Otherwise use modeled joints and supports. */
  fixedBase?: boolean;
}

/** Local N11, N22, N12 (kN/m), M11, M22, M12 (kN·m/m), V13, V23 (kN/m). */
export type ShellForces = [number, number, number, number, number, number, number, number];

export type CaseKind = 'dead' | 'superdead' | 'live' | 'wind' | 'seismic' | 'other';

export interface LoadCase {
  id: string;
  name: string;
  kind: CaseKind;
  /** Self-weight multiplier (applied in −Z) */
  selfWeight?: number;
}

export interface NodalLoad {
  generatedSeismic?: boolean;
  ptPanel?: string;
  case: string;
  node: string;
  /** FX, FY, FZ (kN), MX, MY, MZ (kN·m) in global axes */
  F: DOF6;
}

/** GX/GY/GZ global force, L1/L2/L3 local force, T distributed torque about local 1 (kN·m/m) */
export type LoadDir = 'GX' | 'GY' | 'GZ' | 'L1' | 'L2' | 'L3' | 'T';

export interface MemberLoad {
  case: string;
  member: string;
  dir: LoadDir;
  /** Intensity at the start of the loaded length, kN/m (or kN·m/m for T) */
  w: number;
  /** Intensity at the end of the loaded length (default = w) */
  w2?: number;
  /** Start of the loaded length as a fraction of member length (default 0) */
  a?: number;
  /** End of the loaded length as a fraction of member length (default 1) */
  b?: number;
  /** Object that created the load (slab panel id), so the load goes when the object is removed */
  src?: string;
  assignment?: 'frame' | 'slab';
}

export interface Combo {
  id: string;
  name: string;
  factors: Record<string, number>;
  /** 'strength' combos are used for design, 'service' for deflection */
  kind?: 'strength' | 'service';
}

export interface Story {
  name: string;
  z: number;
}

export interface Diaphragm {
  id: string;
  nodes: string[];
}

export interface Group {
  name: string;
  members: string[];
}

export interface PtProfilePoint {
  /** Distance fraction from the low-coordinate panel edge, from 0 to 1. */
  station: number;
  /** Tendon centerline height above the nominal slab soffit, in meters. */
  height: number;
}

export interface PtTendonLayout {
  layout: 'banded' | 'uniform';
  tendons: number;
  force: number;
  profile?: PtProfilePoint[];
}

export interface PtSlabLayout {
  applyFrameLoads?: boolean;
  system: 'flat-plate' | 'flat-slab' | 'band-beam';
  drop?: { x: number; y: number; depth: number };
  capital?: { x: number; y: number; depth: number };
  bandBeam?: { width: number; depth: number };
  x: PtTendonLayout;
  y: PtTendonLayout;
}

export interface SlabPanel {
  id: string;
  story: string;
  /** Corner coordinates and spans */
  x0: number; y0: number; x1: number; y1: number; z: number;
  type: 'two-way' | 'one-way-x' | 'one-way-y' | 'plank' | 'cantilever' | 'post-tensioned';
  /** A cantilever belonging to a post-tensioned floor. */
  postTensioned?: boolean;
  /** Load case ids the panel loads go to (defaults DL, SDL, LL) */
  cases?: { dead: string; sdl: string; live: string };
  /** User-assigned downward loads by case, kN/m². */
  extraLoads?: Record<string, number>;
  pt?: PtSlabLayout;
  /** Maximum shell grid spacing (m), optionally refined at column heads. */
  mesh?: { size: number; refine?: boolean; winkler?: number };
  /** Superimposed dead load, kN/m² (dead = self-weight + sdl) */
  sdl?: number;
  thickness: number;
  /** Concrete topping thickness for a precast plank, in meters. */
  topping?: number;
  /** Factored-free area loads used for slab design, kN/m² */
  dead: number;
  live: number;
  /** Edges continuous with a neighbouring panel: [x0 edge, x1 edge, y0 edge, y1 edge] */
  continuous: [boolean, boolean, boolean, boolean];
}

export interface FoundationAssignment {
  node: string;
  count: number;
  diameter: number;
  spacing: number;
  thickness: number;
  pileLength: number;
  /** Optional axial stiffness at the head of each identical pile (kN/m). */
  pileAxialStiffness?: number;
}

export interface ModelMeta {
  cfdWind?: Record<string, { summary: CfdWindSummary; stale?: boolean }>;
  foundations?: FoundationAssignment[];
  ptErrors?: string[];
  meshErrors?: string[];
  massFactors?: Record<string, number>;
  mode?: 'building' | 'general' | 'bridge';
  gridX?: { label: string; x: number }[];
  gridY?: { label: string; y: number }[];
  stories?: Story[];
  slabs?: SlabPanel[];
  shellWalls?: ShellWall[];
  note?: string;
  /** Allowable soil bearing for footing design, kN/m² */
  qa?: number;
  /** Seismic weight per level (index = level), kN */
  seismicWeight?: number[];
  /** Equivalent static base shear, kN */
  baseShear?: number;
  /** Lateral load calculation shown in the loads window and the report */
  lateral?: {
    seismicInputError?: string;
    wind?: {
      method: string;
      levels: { story: string; z: number; px: number; py: number; Fx: number; Fy: number; areaX?: number; areaY?: number; q?: number; windward?: number; leeward?: number }[];
    };
    seismic?: {
      method: string; Cs: number; k: number; W: number; V: number; H: number;
      Ss?: number; S1?: number; site?: string; SDS?: number; SD1?: number; Fa?: number; Fv?: number; T?: number; Sa?: number; R?: number; Ie?: number; Cd?: number;
      standardRevision?: 1; basinZone?: number; basinDamping?: number; spectralOverride?: boolean;
      massSource?: Record<string, number>;
      levels: { story: string; z: number; W: number; F: number; center?: { x: number; y: number }; byCase?: Record<string, number> }[];
    };
    combos: string;
  };
}

export interface Model {
  version: 1;
  name: string;
  units: 'kN-m';
  nodes: NodeDef[];
  members: MemberDef[];
  materials: Material[];
  sections: Section[];
  supports: SupportDef[];
  cases: LoadCase[];
  nodalLoads: NodalLoad[];
  memberLoads: MemberLoad[];
  shells?: ShellDef[];
  shellLoads?: ShellLoad[];
  combos: Combo[];
  diaphragms?: Diaphragm[];
  groups?: Group[];
  /** Members designed together with one reinforcement layout (beam/column marks such as B1, C1) */
  designGroups?: Group[];
  analysis?: { dim: '3D' | 'XZ' | 'XY' };
  meta?: ModelMeta;
}

/** A linearly varying load piece on a member, local axes: [w1, w2, w3, torque] at positions a → b (m). */
export interface Seg {
  a: number;
  b: number;
  wa: [number, number, number, number];
  wb: [number, number, number, number];
}

export interface LoadResult {
  id: string;
  name: string;
  /** 6 DOF per node, in model.nodes order */
  disp: Float64Array;
  /** Reactions at supported nodes, global: FX, FY, FZ, MX, MY, MZ */
  reactions: Record<string, number[]>;
  /** Consistent nodal reaction forces from distributed Winkler supports. */
  groundReactions?: Record<string, number[]>;
  /** Member end forces acting on the member, local axes (12 values: end i then end j) */
  end: Record<string, Float64Array>;
  /** Member end displacements in local axes, including rotations recovered at released ends */
  local: Record<string, Float64Array>;
  /** Member loads as local segments */
  segs: Record<string, Seg[]>;
  /** Resultants at the natural centre of each shell. */
  shells?: Record<string, ShellForces>;
  /** Rigid-diaphragm master displacements */
  dia?: Record<string, { x: number; y: number; ux: number; uy: number; rz: number }>;
}

export interface AnalysisStats {
  nodes: number;
  members: number;
  shells?: number;
  dof: number;
  equations: number;
  profile: number;
  solver?: 'skyline' | 'sparse';
  kernel?: 'js' | 'wasm';
  ordering?: 'rcm' | 'amd';
  ms: number;
  warnings: string[];
}

export interface ModalResult {
  /** Active mass for global X, Y and Z (kN·s²/m). */
  totalMass: number[];
  /** Mass of joints free to move in at least one horizontal direction (kN·s²/m). */
  horizontalMass: number;
  iterations: number;
  modes: {
    period: number;
    frequency: number;
    displacement: Float64Array;
    participation: number[];
    massRatio: number[];
    error: number;
  }[];
}

export type AccidentalTorsionCase = 'X+' | 'X-' | 'Y+' | 'Y-';

export interface AnalysisResult {
  cases: Record<string, LoadResult>;
  combos: Record<string, LoadResult>;
  stats: AnalysisStats;
  modal?: ModalResult;
  eccentricModal?: Record<AccidentalTorsionCase, ModalResult>;
  secondOrder?: { source: 'case' | 'combo'; id: string; iterations: number; relativeChange: number };
}
