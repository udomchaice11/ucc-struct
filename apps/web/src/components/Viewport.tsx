import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { foundationLoads, memberAxes, memberEnds, memberExtreme, memberSectionForces, memberStations, memberStress, type FloorShellCut, type ForceKey, type LoadResult, type Model, type Stations, type Status } from '@udomstr/solver';
import { slabLoadForCase } from '../lib/appliedLoads';
import { fmt } from '../lib/format';
import { UNIT_SYS, unitOf, type UnitSys } from '../lib/units';
import { heat, hex } from '../lib/colormap';
import { LabelSpace } from '../lib/labelSpace';
import { shellValue, type ShellComponent } from './ShellResults';

export type Display = 'none' | 'deformed' | 'beam-deflection' | 'stress' | 'design' | ForceKey;
export type ReactionView = { component: number; mode: 'color' | 'bars' };
export const REACTION_COMPONENTS = ['FX', 'FY', 'FZ', 'MX', 'MY', 'MZ'] as const;
export type ViewPreset = '3d' | 'top' | 'front' | 'side';
export type LabelDensity = 'auto' | 'selection' | 'off';
export interface Legend { min: number; max: number; key: ForceKey | 'stress' | 'design' | 'defl' }
type Point = [number, number, number];
type Snap = { point: Point; label: string };
export type SnapOptions = { joints: boolean; midpoints: boolean; grid: boolean };
export interface ViewOpts { sections?: boolean; supports?: boolean; diaphragms?: boolean; extrude: boolean; shrink: boolean; grid: boolean; stories: boolean; axes: boolean; slabs: boolean; memberLabels?: boolean; slabLoadPaths?: boolean; forceValues?: boolean }
export const defaultViewOpts: ViewOpts = { extrude: false, shrink: false, grid: true, stories: true, axes: true, slabs: true, memberLabels: true, slabLoadPaths: true, forceValues: true };

export interface ViewportProps {
  model: Model;
  result: LoadResult | null;
  shellResult?: LoadResult | null;
  shellComponent?: ShellComponent;
  shellCut?: FloorShellCut;
  modalShape?: Float64Array;
  modalPlaying?: boolean;
  animatedResult?: LoadResult;
  units?: UnitSys;
  reactionView?: ReactionView;
  lateralCase?: string;
  displacement?: 'X' | 'Y' | 'Z';
  resultModel?: Model;
  slabGrid?: boolean;
  appliedCase?: string;
  appliedMode?: 'frame' | 'slab';
  display: Display;
  scale?: number;
  selected?: string[];
  labelDensity?: LabelDensity;
  onSelect?: (id: string | null, additive: boolean) => void;
  view?: ViewPreset;
  viewNonce?: number;
  focusZ?: number | null;
  onLegend?: (l: Legend | null) => void;
  hero?: boolean;
  opts?: ViewOpts;
  theme?: 'light' | 'dark';
  ratios?: Map<string, number>;
  designStatuses?: Map<string, Status>;
  /** Member display colours (#rrggbb) when no result is shown */
  colors?: Map<string, string>;
  /** Pointer mode: pick members, or pick points to draw */
  mode?: 'select' | 'draw';
  onPoint?: (p: [number, number, number]) => void;
  onBeamDrag?: (start: [number, number, number], end: [number, number, number]) => void;
  /** First point of a member being drawn */
  drawStart?: [number, number, number] | null;
  onHover?: (p: [number, number, number] | null) => void;
  /** Plan window: show only members at this level (beams on it, columns ending on it) */
  clipZ?: number | null;
  snap?: SnapOptions;
  beamPreview?: boolean;
  onBoxSelect?: (ids: string[], additive: boolean) => void;
  isolate?: boolean;
  zoomSelection?: number;
  onActivate?: () => void;
  /** Joint picking: a click within a few pixels of a node selects the node */
  selectedNodes?: string[];
  onSelectNode?: (id: string, additive: boolean) => void;
}

interface Pal { bg: number; grid1: number; grid2: number; col: [number, number, number]; beam: [number, number, number]; dim: [number, number, number]; node: number; sel: string; pos: string; neg: string; solidCol: number; solidBeam: number; slab: number; edge: number }
const PAL: Record<'light' | 'dark', Pal> = {
  light: { bg: 0xfafcff, grid1: 0xc3ceda, grid2: 0xe1e7ee, col: hex('#152c49'), beam: hex('#29486e'), dim: hex('#b9c4d2'), node: 0x1f3350, sel: '#0b5fff', pos: '#e8613c', neg: '#2f7fe0', solidCol: 0x49698e, solidBeam: 0x6484a7, slab: 0xd8e2ee, edge: 0x5b708c },
  dark: { bg: 0x06080b, grid1: 0x1b2636, grid2: 0x0f1621, col: hex('#a9bcd4'), beam: hex('#5d7798'), dim: hex('#2b3747'), node: 0xc8d6e5, sel: '#38e1ff', pos: '#ff8a4c', neg: '#4cc9ff', solidCol: 0x5d7598, solidBeam: 0x3f5675, slab: 0x22324a, edge: 0x9fb4cc },
};

function textSprite(text: string, color: string) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d')!;
  g.font = '600 40px "Space Grotesk", sans-serif';
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 32, 34);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  s.scale.set(0.55, 0.55, 1);
  return s;
}

const labelStyle: Record<string, { priority: number; offset: number; reference?: boolean; selected?: boolean }> = {
  memtag: { priority: 100, offset: -18, selected: true },
  'force-value-tag': { priority: 65, offset: 10 },
  'joint-reaction-tag': { priority: 65, offset: 12 },
  'applied-load-tag': { priority: 65, offset: 12 },
  gridtag: { priority: 52, offset: 0, reference: true },
  storytag: { priority: 50, offset: 0, reference: true },
  'plan-slab-tag': { priority: 35, offset: 0 },
  'member-id-tag': { priority: 30, offset: -10 },
  'plan-dimension': { priority: 28, offset: 0, reference: true },
};

class ViewLabel extends THREE.Object3D {
  size?: { width: number; height: number };

  constructor(readonly element: HTMLDivElement, readonly style: typeof labelStyle[string], readonly boost: number) {
    super();
  }
}

class Ctl {
  renderer: THREE.WebGLRenderer;
  labels = document.createElement('div');
  labelCamera = new THREE.Matrix4();
  labelProjection = new THREE.Matrix4();
  labelsDirty = true;
  labelFontChanged = () => {
    this.labelsDirty = true;
    for (const group of [this.stat, this.dyn]) {
      for (const item of group.children) if (item instanceof ViewLabel) item.size = undefined;
    }
  };
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(34, 1, 0.05, 5000);
  controls: OrbitControls;
  dyn = new THREE.Group();
  stat = new THREE.Group();
  modalLayer = new THREE.Group();
  modeGeometry?: { position: THREE.BufferAttribute; base: Float32Array; offset: Float32Array };
  mats: LineMaterial[] = [];
  gizmo = new THREE.Scene();
  gizmoCam = new THREE.OrthographicCamera(-1.7, 1.7, 1.7, -1.7, 0.1, 10);
  center = new THREE.Vector3();
  size = 10;
  raf = 0;
  w = 1; h = 1;
  props!: ViewportProps;
  stations = new Map<string, Stations>();
  stationKey: unknown[] = [];
  modelKey: unknown = null;
  staticSig: unknown[] | null = null;
  nodesById = new Map<string, Model['nodes'][number]>();
  lastSig: unknown[] | null = null;
  down: { x: number; y: number; point?: Point; box: boolean } | null = null;
  snapTag = document.createElement('div');
  forceTip = document.createElement('div');
  shellHit?: { mesh: THREE.Mesh; ids: string[] };
  selectionBox = document.createElement('div');
  visibleNodes: Set<string> | undefined;
  selectionIds: Set<string> | undefined;
  rubberBand = document.createElement('div');
  ro: ResizeObserver;
  theme: 'light' | 'dark' = 'light';
  userMoved = false;
  lastAspect = 0;
  private viewDirty = true;
  private movingView = false;
  private largeExtrusion?: { solids: THREE.Group; wire: THREE.LineSegments };

  constructor(public host: HTMLDivElement, hero: boolean) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.autoClear = false;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.labels.className = 'viewport-labels';
    host.appendChild(this.labels);
    this.rubberBand.className = 'beam-rubber-band';
    this.rubberBand.hidden = true;
    host.appendChild(this.rubberBand);
    this.snapTag.className = 'snap-marker';
    this.forceTip.className = 'force-tip';
    this.forceTip.setAttribute('role', 'tooltip');
    this.forceTip.hidden = true;
    this.selectionBox.className = 'selection-box';
    this.snapTag.hidden = this.selectionBox.hidden = true;
    host.append(this.snapTag, this.selectionBox, this.forceTip);
    document.fonts.addEventListener('loadingdone', this.labelFontChanged);
    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.addEventListener('start', () => { this.userMoved = true; this.movingView = true; });
    this.controls.addEventListener('end', () => { this.movingView = false; });
    this.controls.dampingFactor = 0.08;
    if (hero) {
      this.controls.autoRotate = true;
      this.controls.autoRotateSpeed = 0.6;
      this.controls.enableZoom = false;
      this.controls.enablePan = false;
    }
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.75));
    const sun = new THREE.DirectionalLight(0xffffff, 0.9);
    sun.position.set(0.6, -1, 1.4);
    this.scene.add(sun);
    this.scene.add(this.stat, this.dyn, this.modalLayer);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerleave', () => {
      this.props?.onHover?.(null);
      this.snapTag.hidden = this.rubberBand.hidden = this.forceTip.hidden = true;
    });
    el.addEventListener('pointercancel', () => { this.down = null; this.snapTag.hidden = this.rubberBand.hidden = this.selectionBox.hidden = this.forceTip.hidden = true; });
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      const moving = this.controls.update();
      const animated = this.props?.modalPlaying || this.props?.animatedResult;
      if (animated) {
        const phase = performance.now() * Math.PI / 850;
        this.drawMode(this.props.animatedResult ? (1 - Math.cos(phase)) / 2 : Math.sin(phase));
      }
      if (this.largeExtrusion) {
        const { solids, wire } = this.largeExtrusion;
        const simplify = this.movingView || moving || !!animated;
        if (wire.visible !== simplify) { wire.visible = simplify; solids.visible = !simplify; this.viewDirty = true; }
      }
      if (!this.largeExtrusion || moving || animated || this.viewDirty || this.labelsDirty) {
        this.draw();
        this.viewDirty = false;
      }
    };
    loop();
  }

  buildGizmo() {
    this.gizmo.clear();
    const axes: [THREE.Vector3, number, string][] = [
      [new THREE.Vector3(1, 0, 0), 0xe0435a, 'X'],
      [new THREE.Vector3(0, 1, 0), 0x12935a, 'Y'],
      [new THREE.Vector3(0, 0, 1), 0x0b5fff, 'Z'],
    ];
    for (const [d, c, t] of axes) {
      this.gizmo.add(new THREE.ArrowHelper(d, new THREE.Vector3(), 1, c, 0.28, 0.16));
      const s = textSprite(t, '#' + c.toString(16).padStart(6, '0'));
      s.position.copy(d.clone().multiplyScalar(1.38));
      this.gizmo.add(s);
    }
    this.gizmoCam.up.set(0, 0, 1);
  }

  onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const box = !!this.props?.onBoxSelect && this.props.mode !== 'draw';
    this.down = { x: e.clientX, y: e.clientY, point: this.props?.onBeamDrag ? this.snapAt(e.clientX, e.clientY)?.point : undefined, box };
    if (box || this.props?.onBeamDrag) this.renderer.domElement.setPointerCapture(e.pointerId);
  };

  screenPoint(p: Point, rect: DOMRect): Point {
    const v = new THREE.Vector3(...p).project(this.camera);
    return [(v.x + 1) * rect.width / 2, (1 - v.y) * rect.height / 2, v.z];
  }

  /** In a plan window only the members on that level are drawn and pickable. */
  visible(m: Model['members'][number]): boolean {
    if (this.selectionIds && !this.selectionIds.has(m.id)) return false;
    const z = this.props?.clipZ;
    if (z == null) return true;
    const a = this.nodesById.get(m.i), b = this.nodesById.get(m.j);
    if (!a || !b) return false;
    if (m.kind === 'column') return Math.abs(Math.max(a.z, b.z) - z) < 1e-6;
    return Math.abs(a.z - z) < 1e-6 && Math.abs(b.z - z) < 1e-6;
  }

  snapAt(clientX: number, clientY: number): Snap | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const px = clientX - rect.left, py = clientY - rect.top;
    const zc = this.props.clipZ;
    const snap = this.props.snap;
    const m = this.props.model;
    let best: Snap | null = null, distance = 12;
    const test = (point: Point, label: string) => {
      const [x, y, z] = this.screenPoint(point, rect);
      const d = Math.hypot(x - px, y - py);
      if (z >= -1 && z <= 1 && d < distance) {
        distance = d;
        best = { point, label };
      }
    };
    if (snap?.joints ?? zc == null) {
      for (const n of m.nodes) {
        if (zc != null && Math.abs(n.z - zc) > 1e-6) continue;
        test([n.x, n.y, n.z], 'จุดต่อ');
      }
    }
    if (best) return best;
    if (snap?.midpoints) {
      for (const member of m.members) {
        if (member.kind === 'column' || !this.visible(member)) continue;
        const a = this.nodesById.get(member.i), b = this.nodesById.get(member.j);
        if (a && b) test([(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2], 'กึ่งกลางคาน');
      }
    }
    if (best) return best;
    const z = zc ?? this.props.focusZ;
    if (z == null) return null;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((px / rect.width) * 2 - 1, 1 - (py / rect.height) * 2), this.camera);
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -z), hit)) return null;
    if (snap?.grid) {
      const gx = m.meta?.gridX?.reduce<typeof m.meta.gridX[number] | undefined>((a, b) => !a || Math.abs(b.x - hit.x) < Math.abs(a.x - hit.x) ? b : a, undefined);
      const gy = m.meta?.gridY?.reduce<typeof m.meta.gridY[number] | undefined>((a, b) => !a || Math.abs(b.y - hit.y) < Math.abs(a.y - hit.y) ? b : a, undefined);
      if (gx && gy) test([gx.x, gy.y, z], `จุดตัดกริด ${gx.label}/${gy.label}`);
    }
    if (best) return best;
    const free = (v: number) => snap ? Math.round(v / 0.05) * 0.05 : v;
    return { point: [free(hit.x), free(hit.y), z], label: '' };
  }

  onMove = (e: PointerEvent) => {
    if (!this.props || this.props.hero) return;
    if (e.buttons) this.forceTip.hidden = true;
    if (e.buttons && !(e.buttons & 1)) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const down = this.down;
    if (down?.box && (e.buttons & 1)) {
      Object.assign(this.selectionBox.style, {
        left: `${Math.min(e.clientX, down.x) - rect.left}px`, top: `${Math.min(e.clientY, down.y) - rect.top}px`,
        width: `${Math.abs(e.clientX - down.x)}px`, height: `${Math.abs(e.clientY - down.y)}px`,
      });
      this.selectionBox.hidden = Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 5;
      return;
    }
    if (e.buttons && (!down || !this.props.onBeamDrag)) return;
    const now = performance.now();
    if (now - this.lastHover < 24) return;
    this.lastHover = now;
    const snap = this.snapAt(e.clientX, e.clientY);
    this.props.onHover?.(snap?.point ?? null);
    if (!e.buttons && this.props.mode !== 'draw') this.showForceTip(e.clientX - rect.left, e.clientY - rect.top, rect);
    this.snapTag.hidden = true;
    this.rubberBand.hidden = true;
    if (!snap || this.props.mode !== 'draw') return;
    const [x, y] = this.screenPoint(snap.point, rect);
    if (snap.label && this.props.snap) {
      this.snapTag.textContent = snap.label;
      this.snapTag.style.left = `${x}px`;
      this.snapTag.style.top = `${y}px`;
      this.snapTag.hidden = false;
    }
    const from = this.props.beamPreview ? (e.buttons ? down?.point : this.props.drawStart) : null;
    if (from) {
      const [sx, sy] = this.screenPoint(from, rect);
      this.rubberBand.style.left = `${sx}px`;
      this.rubberBand.style.top = `${sy}px`;
      this.rubberBand.style.width = `${Math.hypot(x - sx, y - sy)}px`;
      this.rubberBand.style.transform = `rotate(${Math.atan2(y - sy, x - sx)}rad)`;
      this.rubberBand.hidden = Math.hypot(x - sx, y - sy) <= 5;
    }
  };
  lastHover = 0;

  onUp = (e: PointerEvent) => {
    if (!this.down || e.button !== 0 || this.props.hero) return;
    const start = this.down;
    const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y);
    this.down = null;
    this.rubberBand.hidden = this.selectionBox.hidden = true;
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    if (moved > 5 && start.box) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      const x0 = Math.min(start.x, e.clientX) - rect.left, x1 = Math.max(start.x, e.clientX) - rect.left;
      const y0 = Math.min(start.y, e.clientY) - rect.top, y1 = Math.max(start.y, e.clientY) - rect.top;
      const inside = (n: Model['nodes'][number] | undefined) => {
        if (!n) return false;
        const [x, y, z] = this.screenPoint([n.x, n.y, n.z], rect);
        return z >= -1 && z <= 1 && x >= x0 && x <= x1 && y >= y0 && y <= y1;
      };
      const ids = this.props.model.members.filter((m) => this.visible(m) && inside(this.nodesById.get(m.i)) && inside(this.nodesById.get(m.j))).map((m) => m.id);
      this.props.onBoxSelect?.(ids, additive);
      return;
    }
    if (moved > 5 && this.props.onBeamDrag) {
      const startPoint = start.point, endPoint = this.snapAt(e.clientX, e.clientY)?.point;
      if (startPoint && endPoint) this.props.onBeamDrag(startPoint, endPoint);
      return;
    }
    if (moved > 5) return;
    this.props.onActivate?.();
    if (this.props.mode === 'draw') {
      const p = this.snapAt(e.clientX, e.clientY)?.point;
      if (p) this.props.onPoint?.(p);
      return;
    }
    if (!this.props.onSelect) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const px = e.clientX - rect.left, py = e.clientY - rect.top;
    const m = this.props.model;
    if (this.props.onSelectNode) {
      const v0 = new THREE.Vector3();
      let bn: string | null = null, bd = 7;
      const zc = this.props.clipZ;
      for (const n of m.nodes) {
        if (this.visibleNodes && !this.visibleNodes.has(n.id)) continue;
        if (zc != null && Math.abs(n.z - zc) > 1e-6) continue;
        v0.set(n.x, n.y, n.z).project(this.camera);
        if (v0.z > 1) continue;
        const d = Math.hypot((v0.x + 1) * 0.5 * rect.width - px, (1 - v0.y) * 0.5 * rect.height - py);
        if (d < bd) { bd = d; bn = n.id; }
      }
      if (bn) { this.props.onSelectNode(bn, additive); return; }
    }
    this.props.onSelect(this.pickMember(px, py, rect)?.member.id ?? null, additive);
  };

  private pickMember(px: number, py: number, rect: DOMRect) {
    let hit: { member: Model['members'][number]; relative: number } | null = null;
    let distance = 12, depth = Infinity;
    const point = new THREE.Vector3();
    const project = (p: Point) => {
      point.set(...p).applyMatrix4(this.camera.matrixWorldInverse);
      const w = -point.z;
      point.applyMatrix4(this.camera.projectionMatrix);
      return { x: (point.x + 1) * rect.width / 2, y: (1 - point.y) * rect.height / 2, z: point.z, w };
    };
    for (const member of this.props.model.members) {
      if (!this.visible(member)) continue;
      const i = this.nodesById.get(member.i), j = this.nodesById.get(member.j);
      if (!i || !j) continue;
      const [first, last] = memberEnds(i, j, member.offset);
      const a = project(first), b = project(last);
      if (a.z < -1 || a.z > 1 || b.z < -1 || b.z > 1) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const squared = dx * dx + dy * dy;
      const t = squared ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / squared)) : 0;
      const d = Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
      const z = a.z + t * (b.z - a.z);
      if (d < distance - 0.25 || (d <= distance && z < depth)) {
        distance = d;
        depth = z;
        // Length along the member uses perspective-correct interpolation of the projected hit.
        hit = { member, relative: (t * a.w) / ((1 - t) * b.w + t * a.w) };
      }
    }
    return hit;
  }

  private showForceTip(x: number, y: number, rect: DOMRect) {
    this.forceTip.hidden = true;
    const { display, result, units = 'kN' } = this.props;
    const c = this.props.shellComponent;
    if (c && this.shellHit && this.props.shellResult?.shells) {
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(2 * x / rect.width - 1, 1 - 2 * y / rect.height), this.camera);
      const hit = ray.intersectObject(this.shellHit.mesh)[0];
      const id = hit?.faceIndex == null ? undefined : this.shellHit.ids[Math.floor(hit.faceIndex / 2)];
      const f = id && this.props.shellResult.shells[id];
      if (f) {
        const U = UNIT_SYS[units];
        this.placeForceTip(`${id} · ${c} ${fmt(shellValue(f, c) * U.f, U.d)} ${c.startsWith('M') ? U.M : U.F}/m`, x, y, rect);
        return;
      }
    }
    if (!result || !['N', 'V2', 'V3', 'T', 'M2', 'M3'].includes(display)) return;
    const hit = this.pickMember(x, y, rect);
    if (!hit) return;
    const { member, relative } = hit;
    const i = this.nodesById.get(member.i)!, j = this.nodesById.get(member.j)!;
    const [a, b] = memberEnds(i, j, member.offset);
    const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const distance = relative * length;
    const forces = memberSectionForces(result, member.id, distance);
    if (!forces || !Number.isFinite(distance)) return;
    const key = display as ForceKey;
    const value = forces[key] * UNIT_SYS[units].f;
    this.placeForceTip(`${member.name ?? member.id} · ${result.id} · x ${fmt(distance, 2)} m · ${key} ${fmt(value, UNIT_SYS[units].d)} ${unitOf(units, key)}`, x, y, rect);
  }

  private placeForceTip(text: string, x: number, y: number, rect: DOMRect) {
    this.forceTip.textContent = text;
    this.forceTip.style.left = `${Math.max(6, Math.min(x + 12, rect.width - 244))}px`;
    this.forceTip.style.top = `${Math.max(4, Math.min(y + 12, rect.height - 44))}px`;
    this.forceTip.hidden = false;
  }

  resize() {
    const r = this.host.getBoundingClientRect();
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.renderer.setSize(this.w, this.h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.labelsDirty = true;
    this.viewDirty = true;
    this.camera.aspect = this.w / this.h;
    this.camera.updateProjectionMatrix();
    for (const m of this.mats) m.resolution.set(this.w, this.h);
    // re-frame while the user has not moved the camera (the window size settles after layout)
    if (this.props && !this.userMoved && Math.abs(this.camera.aspect - this.lastAspect) > 0.02) this.setView(this.props.view ?? '3d');
    this.lastAspect = this.camera.aspect;
  }

  lines(pos: number[], col: number[], width: number, opacity = 1, dashed = false): LineSegments2 {
    const g = new LineSegmentsGeometry();
    g.setPositions(pos);
    g.setColors(col);
    const mat = new LineMaterial({ vertexColors: true, linewidth: width, transparent: opacity < 1, opacity, worldUnits: false, dashed, dashSize: 0.35, gapSize: 0.25 });
    mat.resolution.set(this.w, this.h);
    this.mats.push(mat);
    const l = new LineSegments2(g, mat);
    if (dashed) l.computeLineDistances();
    return l;
  }

  clear(group: THREE.Group) {
    this.labelsDirty = true;
    group.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
      const any = o as THREE.Mesh;
      any.geometry?.dispose?.();
      const mat = any.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose?.();
      if (o instanceof ViewLabel) o.element.remove();
    });
    group.clear();
  }

  setView(v: ViewPreset, bounds?: THREE.Box3) {
    const c = bounds ? bounds.getCenter(new THREE.Vector3()) : this.center.clone();
    if (this.props?.clipZ != null) c.z = this.props.clipZ;
    const p = this.camera.position;
    const flat = v !== '3d';
    this.camera.fov = flat ? 5 : 34;
    this.camera.updateProjectionMatrix();
    const portrait = this.camera.aspect < 1 ? Math.min(6, 0.95 / this.camera.aspect) : 1;
    const dims = bounds?.getSize(new THREE.Vector3());
    const s = portrait * (dims ? Math.max(dims.x, dims.y, dims.z, 0.8) : this.size) * (flat ? Math.tan((17 * Math.PI) / 180) / Math.tan((2.5 * Math.PI) / 180) : 1) * (this.props?.hero ? 1 : 1.15);
    if (v === 'top') p.set(c.x, c.y - s * 0.001, c.z + s * 2.0);
    else if (v === 'front') p.set(c.x, c.y - s * 2.0, c.z);
    else if (v === 'side') p.set(c.x + s * 2.0, c.y, c.z);
    else p.set(c.x + s * 1.3, c.y - s * 1.85, c.z + s * 1.05);
    this.controls.target.copy(c);
    this.controls.update();
  }

  update(props: ViewportProps) {
    const prev = this.props;
    this.props = props;
    this.viewDirty = true;
    if (prev?.display !== props.display || prev?.result !== props.result || prev?.mode !== props.mode || prev?.clipZ !== props.clipZ) this.forceTip.hidden = true;
    if (props.clipZ !== prev?.clipZ || props.mode !== prev?.mode) this.snapTag.hidden = this.rubberBand.hidden = true;
    if (props.labelDensity !== prev?.labelDensity || props.opts?.axes !== prev?.opts?.axes) this.labelsDirty = true;
    this.controls.enableRotate = props.clipZ == null;
    this.controls.mouseButtons.LEFT = props.onBeamDrag || props.onBoxSelect ? undefined : THREE.MOUSE.ROTATE;
    if (!props.onBeamDrag) this.rubberBand.hidden = true;
    if (!props.snap) this.snapTag.hidden = true;
    const isolated = props.isolate && !!props.selected?.length;
    this.selectionIds = isolated ? new Set(props.selected) : undefined;
    this.visibleNodes = isolated ? new Set(props.model.members.filter((m) => this.selectionIds!.has(m.id)).flatMap((m) => [m.i, m.j])) : undefined;
    const theme = props.theme ?? 'light';
    if (theme !== this.theme || !prev) {
      this.theme = theme;
      this.renderer.setClearColor(PAL[theme].bg, 1);
      this.buildGizmo();
      this.staticSig = null;
      this.lastSig = null;
    }
    const { model, result } = props;
    const opts = props.opts ?? defaultViewOpts;
    if (this.modelKey !== model) {
      const first = !prev || prev.model.meta?.gridX !== model.meta?.gridX || prev.model.meta?.gridY !== model.meta?.gridY
        || (!this.userMoved && prev.model.nodes.length !== model.nodes.length && props.clipZ == null);
      this.modelKey = model;
      this.nodesById = new Map(model.nodes.map((node) => [node.id, node]));
      this.computeBounds(model);
      if (first || props.hero) this.setView(props.view ?? '3d');
    }
    if (prev?.modalShape !== props.modalShape || prev?.animatedResult !== props.animatedResult
      || ((props.modalShape || props.animatedResult) && (prev?.model !== model || theme !== (prev.theme ?? 'light') || prev.scale !== props.scale))) {
      this.setMode(model, props.modalShape ?? props.animatedResult?.disp, props.animatedResult);
    } else if (prev?.modalPlaying && !props.modalPlaying) this.drawMode(1);
    const ssig = [model, opts.grid, opts.stories, opts.supports, props.isolate, (props.isolate ? props.selected ?? [] : []).join('|'), props.focusZ, theme, props.clipZ];
    if (!this.staticSig || ssig.some((v, i) => v !== this.staticSig![i])) {
      this.staticSig = ssig;
      this.buildStatic(model, opts);
    }
    if (prev && props.viewNonce !== prev.viewNonce) { this.userMoved = false; this.setView(props.view ?? '3d'); }
    else if (prev?.clipZ != null && props.clipZ != null && prev.clipZ !== props.clipZ) {
      const rise = props.clipZ - this.controls.target.z;
      this.camera.position.z += rise;
      this.controls.target.z = props.clipZ;
      this.controls.update();
    }
    if (props.zoomSelection && prev?.zoomSelection !== props.zoomSelection) {
      const members = new Set(props.selected);
      const joints = new Set(props.selectedNodes);
      for (const m of model.members) if (members.has(m.id)) { joints.add(m.i); joints.add(m.j); }
      const b = new THREE.Box3();
      for (const id of joints) {
        const n = this.nodesById.get(id);
        if (n) b.expandByPoint(new THREE.Vector3(n.x, n.y, props.clipZ ?? n.z));
      }
      if (!b.isEmpty()) { this.userMoved = true; this.setView(props.view ?? '3d', b); }
    }
    const needsDeflection = props.display === 'deformed' || props.display === 'beam-deflection';
    const needsStations = needsDeflection || ['N', 'V2', 'V3', 'T', 'M2', 'M3', 'stress'].includes(props.display);
    const stationKey = [result, model, needsStations, needsDeflection, props.clipZ, props.isolate, props.isolate ? props.selected?.join('|') : ''];
    if (stationKey.some((value, index) => value !== this.stationKey[index])) {
      this.stationKey = stationKey;
      this.stations.clear();
      if (result && needsStations) for (const m of model.members) {
        if (this.visible(m) && result.end[m.id] && result.local[m.id]) {
          this.stations.set(m.id, memberStations(model, result, m.id, 15, needsDeflection));
        }
      }
    }
    const sig = [model, result, props.display, props.scale, (props.selected ?? []).join('|'), props.focusZ, opts.extrude, opts.shrink, opts.slabs, opts.sections, opts.diaphragms, props.isolate, opts.memberLabels, opts.slabLoadPaths, opts.forceValues, props.units, props.reactionView, props.lateralCase, props.displacement, props.resultModel, props.slabGrid, props.appliedCase, props.appliedMode, theme, props.ratios, props.designStatuses, props.colors, props.clipZ, (props.drawStart ?? []).join(','), (props.selectedNodes ?? []).join('|'), props.shellComponent, props.shellResult, props.shellCut];
    if (this.lastSig && sig.every((v, i) => v === this.lastSig![i])) return;
    this.lastSig = sig;
    this.buildDynamic(opts);
  }

  private setMode(model: Model, shape?: Float64Array, result?: LoadResult) {
    this.clear(this.modalLayer);
    this.modeGeometry = undefined;
    if (!shape || shape.length !== model.nodes.length * 6) return;
    const nodeIndex = new Map(model.nodes.map((node, i) => [node.id, i * 6]));
    const base: number[] = [], offset: number[] = [];
    const add = (a: string, b: string, ends?: [Point, Point]) => {
      for (const [k, id] of [a, b].entries()) {
        const node = this.nodesById.get(id)!, d = nodeIndex.get(id)!;
        base.push(...(ends?.[k] ?? [node.x, node.y, node.z]));
        offset.push(shape[d], shape[d + 1], shape[d + 2]);
      }
    };
    for (const member of model.members) {
      const a = this.nodesById.get(member.i), b = this.nodesById.get(member.j);
      if (!a || !b) continue;
      const ends = memberEnds(a, b, member.offset);
      if (!result?.end[member.id] || !result.local[member.id]) { add(member.i, member.j, ends); continue; }
      const stations = memberStations(model, result, member.id, model.members.length > 4000 ? 4 : 12, true);
      for (let i = 1; i < stations.s.length; i++) for (const j of [i - 1, i]) {
        const t = stations.s[j] / stations.L;
        for (let k = 0; k < 3; k++) base.push(ends[0][k] + t * (ends[1][k] - ends[0][k]));
        offset.push(...stations.defl[j]);
      }
    }
    for (const shell of model.shells ?? []) for (let i = 0; i < 4; i++) add(shell.nodes[i], shell.nodes[(i + 1) % 4]);
    let largest = 0;
    for (let i = 0; i < offset.length; i += 3) largest = Math.max(largest, Math.hypot(offset[i], offset[i + 1], offset[i + 2]));
    if (largest <= 0) return;
    const scale = (this.size * 0.09 * (result ? this.props.scale ?? 1 : 1)) / largest;
    const geometry = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(Float32Array.from(base), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', position);
    const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: this.theme === 'light' ? 0xc0364c : 0xff8a94, depthTest: false }));
    lines.frustumCulled = false;
    lines.renderOrder = 10;
    this.modeGeometry = { position, base: Float32Array.from(base), offset: Float32Array.from(offset, (value) => value * scale) };
    this.modalLayer.add(lines);
    this.drawMode(1);
  }

  private drawMode(factor: number) {
    if (!this.modeGeometry) return;
    const { position, base, offset } = this.modeGeometry;
    for (let i = 0; i < base.length; i++) position.array[i] = base[i] + factor * offset[i];
    position.needsUpdate = true;
  }

  computeBounds(model: Model) {
    const b = new THREE.Box3();
    for (const n of model.nodes) b.expandByPoint(new THREE.Vector3(n.x, n.y, n.z));
    const { gridX = [], gridY = [], stories = [] } = model.meta ?? {};
    if (gridX.length && gridY.length) {
      b.expandByPoint(new THREE.Vector3(Math.min(...gridX.map((g) => g.x)), Math.min(...gridY.map((g) => g.y)), stories[0]?.z ?? 0));
      b.expandByPoint(new THREE.Vector3(Math.max(...gridX.map((g) => g.x)), Math.max(...gridY.map((g) => g.y)), stories.at(-1)?.z ?? 0));
    }
    b.getCenter(this.center);
    const sz = new THREE.Vector3();
    b.getSize(sz);
    this.size = Math.max(sz.x, sz.y, sz.z, 1);
  }

  buildStatic(model: Model, opts: ViewOpts) {
    this.clear(this.stat);
    const P = PAL[this.theme];
    const zs = model.nodes.map((n) => n.z);
    const zmin = Math.min(model.meta?.stories?.[0]?.z ?? Infinity, ...zs);
    const grid = new THREE.GridHelper(this.size * 4, 40, P.grid1, P.grid2);
    grid.rotation.x = Math.PI / 2;
    grid.position.set(this.center.x, this.center.y, (Number.isFinite(zmin) ? zmin : 0) - 0.002);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = this.theme === 'light' ? 0.7 : 1;
    if (opts.grid) this.stat.add(grid);
    else { grid.geometry.dispose(); (grid.material as THREE.Material).dispose(); }
    const nodes = new Map(model.nodes.map((n) => [n.id, n]));
    // support symbols: fixed = block, pinned = pyramid, roller = pyramid on a ball, other = small ball
    const u = Math.min(this.size * 0.016, 0.45);
    const cone = new THREE.ConeGeometry(u, u * 1.75, 4);
    cone.rotateX(-Math.PI / 2);
    const box = new THREE.BoxGeometry(u * 1.8, u * 1.8, u * 0.9);
    const ball = new THREE.SphereGeometry(u * 0.42, 12, 8);
    const cmat = new THREE.MeshBasicMaterial({ color: this.theme === 'light' ? 0x0b5fff : 0x38e1ff, transparent: true, opacity: 0.6 });
    for (const s of opts.supports === false ? [] : model.supports) {
      if (this.visibleNodes && !this.visibleNodes.has(s.node)) continue;
      const n = nodes.get(s.node);
      if (!n) continue;
      if (s.spring?.some((k) => k > 0)) this.stat.add(this.tag('K', n.x, n.y, n.z, 'memtag', 6));
      const [ux, uy, uz, rx, ry, rz] = s.fix;
      const fixed = ux && uy && uz && rx && ry && rz;
      const pinned = ux && uy && uz && !rx && !ry;
      if (fixed) {
        const mesh = new THREE.Mesh(box, cmat);
        mesh.position.set(n.x, n.y, n.z - u * 0.45);
        this.stat.add(mesh);
      } else if (pinned || (uz && !ux && !uy)) {
        const mesh = new THREE.Mesh(cone, cmat);
        mesh.position.set(n.x, n.y, n.z - u * 0.88);
        this.stat.add(mesh);
        if (!pinned) {
          const b = new THREE.Mesh(ball, cmat);
          b.position.set(n.x, n.y, n.z - u * 2.2);
          this.stat.add(b);
        }
      } else {
        const b = new THREE.Mesh(ball, cmat);
        b.position.set(n.x, n.y, n.z - u * 0.5);
        this.stat.add(b);
      }
    }
    if (this.props?.hero) return;
    const gx = model.meta?.gridX, gy = model.meta?.gridY;
    if (opts.grid && gx?.length && gy?.length) {
      const xs = gx.map((g) => g.x), ys = gy.map((g) => g.y);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const off = this.size * 0.08;
      const z = this.props?.clipZ ?? this.props?.focusZ ?? zmin;
      const pos: number[] = [], col: number[] = [];
      const c = hex(this.theme === 'light' ? '#7d8da3' : '#4c5d75');
      for (const g of gx) { pos.push(g.x, y0 - off, z, g.x, y1 + off, z); col.push(...c, ...c); }
      for (const g of gy) { pos.push(x0 - off, g.y, z, x1 + off, g.y, z); col.push(...c, ...c); }
      this.stat.add(this.lines(pos, col, 1, 0.8, true));
      for (const g of gx) { this.stat.add(this.tag(g.label, g.x, y0 - off * 1.35, z)); this.stat.add(this.tag(g.label, g.x, y1 + off * 1.35, z)); }
      for (const g of gy) { this.stat.add(this.tag(g.label, x0 - off * 1.35, g.y, z)); this.stat.add(this.tag(g.label, x1 + off * 1.35, g.y, z)); }
      if (this.props.clipZ != null) {
        const sortedX = [...xs].sort((a, b) => a - b);
        const sortedY = [...ys].sort((a, b) => a - b);
        sortedX.slice(1).forEach((x, index) => {
          const prev = sortedX[index];
          this.stat.add(this.tag(`${(x - prev).toFixed(2)} m`, (x + prev) / 2, y0 - off * 0.85, z, 'plan-dimension'));
        });
        sortedY.slice(1).forEach((y, index) => {
          const prev = sortedY[index];
          this.stat.add(this.tag(`${(y - prev).toFixed(2)} m`, x1 + off * 0.85, (y + prev) / 2, z, 'plan-dimension'));
        });
      }
    }
    const st = model.meta?.stories;
    if (opts.stories && st && gx?.length && gy?.length && this.props?.clipZ == null) {
      const xs = gx.map((g) => g.x), ys = gy.map((g) => g.y);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const off = this.size * 0.04;
      const pos: number[] = [], col: number[] = [];
      const c = hex(this.theme === 'light' ? '#9fb0c5' : '#33445c');
      for (const s of st) {
        const z = s.z;
        pos.push(x0 - off, y0 - off, z, x1 + off, y0 - off, z, x1 + off, y0 - off, z, x1 + off, y1 + off, z, x1 + off, y1 + off, z, x0 - off, y1 + off, z, x0 - off, y1 + off, z, x0 - off, y0 - off, z);
        for (let k = 0; k < 8; k++) col.push(...c);
        this.stat.add(this.tag(`${s.name}  ${s.z >= 0 ? '+' : ''}${s.z.toFixed(2)}`, x1 + off * 2.2, y0 - off * 2.2, z, 'storytag'));
      }
      this.stat.add(this.lines(pos, col, 1, 0.55));
    }
  }

  tag(text: string, x: number, y: number, z: number, cls = 'gridtag', boost = 0) {
    const el = document.createElement('div');
    el.className = cls;
    el.textContent = text;
    el.style.visibility = 'hidden';
    this.labels.appendChild(el);
    const o = new ViewLabel(el, labelStyle[cls.split(' ')[0]], boost);
    o.position.set(x, y, z);
    return o;
  }

  drawLabels() {
    if (!this.labelsDirty && this.labelCamera.equals(this.camera.matrixWorld) && this.labelProjection.equals(this.camera.projectionMatrix)) return;
    this.labelsDirty = false;
    this.labelCamera.copy(this.camera.matrixWorld);
    this.labelProjection.copy(this.camera.projectionMatrix);
    const density = this.props?.labelDensity ?? 'auto';
    const space = new LabelSpace(this.w, this.h);
    if (!this.props?.hero && (this.props?.opts ?? defaultViewOpts).axes) {
      space.place({ left: 12, top: this.h - 100, width: 88, height: 88 });
    }
    const projected = new THREE.Vector3();
    const candidates = [...this.stat.children, ...this.dyn.children].filter((item): item is ViewLabel => item instanceof ViewLabel);
    candidates.sort((a, b) => b.style.priority + b.boost - a.style.priority - a.boost);

    // Read label sizes together before moving them. Labels stay measurable while hidden.
    for (const label of candidates) label.size ??= { width: label.element.offsetWidth, height: label.element.offsetHeight };
    for (const label of candidates) {
      const { element, style, boost, size } = label;
      const selected = style.selected || boost >= 50;
      let shown = false;
      if (size && (style.reference || density === 'auto' || (density === 'selection' && selected))) {
        projected.copy(label.position).project(this.camera);
        if (projected.z >= -1 && projected.z <= 1) {
          const left = (projected.x + 1) * this.w / 2 - size.width / 2;
          const top = (1 - projected.y) * this.h / 2 - size.height / 2;
          const offsets = selected ? [style.offset, -style.offset] : [style.offset];
          const offset = offsets.find((dy) => space.place({ left, top: top + dy, ...size }));
          if (offset !== undefined) {
            element.style.transform = `translate(${left}px, ${top + offset}px)`;
            shown = true;
          }
        }
      }
      element.style.visibility = shown ? 'visible' : 'hidden';
    }
  }

  private buildShellOverlay(opts: ViewOpts) {
    this.shellHit = undefined;
    const { model, shellResult, shellComponent, clipZ } = this.props;
    if (opts.slabs === false || !model.shells?.length) return;
    const contour = !!(shellComponent && shellResult?.shells);
    const colourPositive = new THREE.Color('#dc4937'), colourNegative = new THREE.Color('#2162b5'), neutral = new THREE.Color('#edf1f7');
    const meshFill = new THREE.Color(this.theme === 'dark' ? '#366480' : '#95bbd4');
    const position: number[] = [], color: number[] = [], lines: number[] = [], ids: string[] = [];
    let peak = 0;
    if (contour) for (const f of Object.values(shellResult!.shells!)) peak = Math.max(peak, Math.abs(shellValue(f, shellComponent!)));
    const addFace = (corners: THREE.Vector3[], colour: THREE.Color) => {
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const point = corners[i];
        position.push(point.x, point.y, point.z);
        color.push(colour.r, colour.g, colour.b);
      }
    };

    for (const shell of model.shells) {
      const nodes = shell.nodes.map((id) => this.nodesById.get(id));
      if (nodes.some((node) => !node || (clipZ != null && Math.abs(node.z - clipZ) > 1e-6))) continue;
      const points = nodes.map((node) => new THREE.Vector3(node!.x, node!.y, node!.z));
      const normal = points[1].clone().sub(points[0]).cross(points[3].clone().sub(points[0])).normalize();
      const f = shellResult?.shells?.[shell.id];
      const value = contour && f ? shellValue(f, shellComponent!) : 0;
      const tint = contour && f ? neutral.clone().lerp(value < 0 ? colourNegative : colourPositive, peak ? Math.abs(value) / peak : 0) : meshFill;
      const solid = opts.extrude && clipZ == null && !contour;
      const top = points.map((point) => point.clone().addScaledVector(normal, solid ? (shell.midOffset ?? 0) + shell.thickness / 2 : 0.004));
      addFace(top, tint);
      ids.push(shell.id);
      if (solid) {
        const bottom = points.map((point) => point.clone().addScaledVector(normal, (shell.midOffset ?? 0) - shell.thickness / 2));
        addFace(bottom, tint);
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4;
          addFace([top[i], top[j], bottom[j], bottom[i]], tint);
        }
      }
      for (let i = 0; i < 4; i++) {
        const a = top[i], b = top[(i + 1) % 4];
        lines.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
    }
    if (!ids.length) return;
    const surfaces = new THREE.BufferGeometry();
    surfaces.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    surfaces.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    const mesh = new THREE.Mesh(surfaces, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide,
      transparent: true, opacity: contour ? 0.86 : 0.36, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
    mesh.renderOrder = 1;
    this.dyn.add(mesh);
    const grid = new THREE.BufferGeometry();
    grid.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    const edges = new THREE.LineSegments(grid, new THREE.LineBasicMaterial({
      color: this.theme === 'dark' ? 0xa0c6db : 0x294764, transparent: true, opacity: contour ? 0.3 : 0.65, depthWrite: false,
    }));
    edges.renderOrder = 2;
    this.dyn.add(edges);
    if (contour) this.shellHit = { mesh, ids };
  }

  buildDynamic(opts: ViewOpts) {
    this.clear(this.dyn);
    this.largeExtrusion = undefined;
    this.buildShellOverlay(opts);
    this.mats = this.mats.filter((m) => this.stat.children.some((c) => (c as LineSegments2).material === m));
    const P = PAL[this.theme];
    const { model, result, display, focusZ } = this.props;
    const cut = this.props.shellCut;
    if (cut && (this.props.clipZ == null || Math.abs(this.props.clipZ - cut.level) < 1e-6)) {
      const z = cut.level + 0.02;
      const ends = cut.axis === 'X' ? [cut.at, cut.from, z, cut.at, cut.to, z] : [cut.from, cut.at, z, cut.to, cut.at, z];
      const color = hex(this.theme === 'light' ? '#7929a7' : '#dca2fb');
      const line = this.lines(ends, [...color, ...color], 3.5, 1, true);
      line.material.depthTest = false;
      line.renderOrder = 9;
      this.dyn.add(line);
    }
    const selected = new Set(this.props.selected ?? []);
    const scale = this.props.scale ?? 1;
    const nodes = new Map(model.nodes.map((n) => [n.id, n]));
    const secs = new Map(model.sections.map((s) => [s.id, s]));
    const key: ForceKey | null = display !== 'none' && display !== 'deformed' && display !== 'beam-deflection' && display !== 'stress' && display !== 'design' && result ? display : null;
    const memberVal = new Map<string, number>();
    let gmax = 0;
    if (key) {
      for (const m of model.members) {
        const st = this.stations.get(m.id);
        if (!st) continue;
        const e = memberExtreme(st, key).absMax;
        memberVal.set(m.id, e);
        gmax = Math.max(gmax, e);
      }
      let mn = Infinity, mx = -Infinity;
      for (const st of this.stations.values()) for (const v of st[key]) { mn = Math.min(mn, v); mx = Math.max(mx, v); }
      this.props.onLegend?.({ min: mn, max: mx, key });
    } else if (display === 'stress' && result) {
      for (const m of model.members) {
        const st = this.stations.get(m.id);
        if (!st) continue;
        const s = memberStress(model, st, m.id) / 1000;
        memberVal.set(m.id, s);
        gmax = Math.max(gmax, s);
      }
      this.props.onLegend?.({ min: 0, max: gmax, key: 'stress' });
    } else if (display === 'design') {
      this.props.onLegend?.({ min: 0, max: 1, key: 'design' });
    } else this.props.onLegend?.(null);

    const inFocus = (zi: number, zj: number) => focusZ == null || (Math.abs(zi - focusZ) < 1e-6 && Math.abs(zj - focusZ) < 1e-6) || (Math.abs(Math.max(zi, zj) - focusZ) < 1e-6 && Math.abs(zi - zj) > 1e-6);
    const colorOf = (id: string, kind: string | undefined): [number, number, number] => {
      if (display === 'deformed' && result) return P.dim;
      if (display === 'design') {
        const status = this.props.designStatuses?.get(id);
        return status === 'ok' ? hex('#13856a') : status === 'warn' ? hex('#bd6b17') : status === 'fail' ? hex('#c73558') : P.dim;
      }
      if ((key || display === 'stress') && gmax > 0) return heat((memberVal.get(id) ?? 0) / gmax);
      const c = this.props.colors?.get(id);
      if (c) return hex(c);
      return kind === 'column' ? P.col : P.beam;
    };
    const shrink = opts.shrink ? 0.12 : 0;

    if (opts.extrude) {
      const batches = new Map<number, { matrix: THREE.Matrix4; color: THREE.Color }[]>();
      const instances = new THREE.BoxGeometry(1, 1, 1);
      const edgeGeometry = new THREE.EdgesGeometry(instances);
      const corners = edgeGeometry.getAttribute('position');
      const edgePoints = { normal: [] as number[], selected: [] as number[] };
      const wirePoints: number[] = [], wireColors: number[] = [];
      const point = new THREE.Vector3();
      const widths = new THREE.Vector3();
      const showAllEdges = model.members.length <= 4000;
      const ghost = display === 'deformed' && !!result;
      for (const m of model.members) {
        if (!this.visible(m)) continue;
        const [pa, pb] = memberEnds(nodes.get(m.i)!, nodes.get(m.j)!, m.offset);
        const sec = secs.get(m.section);
        if (!sec || Math.hypot(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]) <= 1e-9) continue;
        const bw = sec.shape?.b ?? Math.sqrt(sec.A), hd = sec.shape?.h ?? Math.sqrt(sec.A);
        const { L, R } = memberAxes(pa, pb, m.angle);
        const e1 = new THREE.Vector3(R[0], R[1], R[2]);
        const e2 = new THREE.Vector3(R[3], R[4], R[5]);
        const e3 = new THREE.Vector3(R[6], R[7], R[8]);
        const focused = inFocus(pa[2], pb[2]);
        let c = colorOf(m.id, m.kind);
        if (!key && display !== 'stress' && display !== 'design' && !ghost) {
          const custom = this.props.colors?.get(m.id);
          c = custom ? hex(custom) : hex('#' + (m.kind === 'column' ? P.solidCol : P.solidBeam).toString(16));
        }
        if (!focused) c = c.map((v) => v * 0.35 + 0.6 * (this.theme === 'light' ? 1 : 0)) as [number, number, number];
        const mid = new THREE.Vector3((pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2);
        if (m.kind !== 'column' && Math.abs(e1.z) <= 0.999) mid.addScaledVector(e2, m.upturn ? hd / 2 - 0.12 : -hd / 2);
        const opacity = ghost ? 0.14 : focused ? 1 : 0.35;
        const batch = batches.get(opacity) ?? [];
        batches.set(opacity, batch);
        const active = selected.has(m.id);
        if (!showAllEdges) { wirePoints.push(...pa, ...pb); wireColors.push(...c, ...c); }
        const addPart = (height: number, width: number, offset: number) => {
          const matrix = new THREE.Matrix4().makeBasis(e1, e2, e3).scale(widths.set(L * (1 - shrink), height, width))
            .setPosition(mid.clone().addScaledVector(e2, offset));
          batch.push({ matrix, color: new THREE.Color(...c) });
          if (active || showAllEdges) {
            const positions = active ? edgePoints.selected : edgePoints.normal;
            for (let i = 0; i < corners.count; i++) {
              point.fromBufferAttribute(corners, i).applyMatrix4(matrix);
              positions.push(point.x, point.y, point.z);
            }
          }
        };
        if (sec.shape?.kind === 'tee') {
          addPart(hd - sec.shape.tf, bw, -sec.shape.tf / 2);
          addPart(sec.shape.tf, sec.shape.bf, (hd - sec.shape.tf) / 2);
        } else {
          addPart(hd, bw, 0);
        }
      }
      const solids = new THREE.Group();
      for (const [opacity, batch] of batches) {
        const material = new THREE.MeshLambertMaterial({ opacity, transparent: opacity < 1, depthWrite: !ghost });
        const mesh = new THREE.InstancedMesh(instances, material, batch.length);
        batch.forEach(({ matrix, color }, i) => { mesh.setMatrixAt(i, matrix); mesh.setColorAt(i, color); });
        solids.add(mesh);
      }
      this.dyn.add(solids);
      if (wirePoints.length) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(wirePoints, 3));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(wireColors, 3));
        const wire = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ vertexColors: true }));
        wire.visible = false;
        this.dyn.add(wire);
        this.largeExtrusion = { solids, wire };
      }
      edgeGeometry.dispose();
      if (!batches.size) instances.dispose();
      for (const mode of ['normal', 'selected'] as const) {
        if (!edgePoints[mode].length) continue;
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(edgePoints[mode], 3));
        const active = mode === 'selected';
        this.dyn.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
          color: active ? P.sel : P.edge, transparent: !active, opacity: active ? 1 : ghost ? 0.15 : 0.45,
        })));
      }
      if (opts.slabs && !this.selectionIds && this.props.clipZ == null) {
        const smat = new THREE.MeshLambertMaterial({ color: P.slab, transparent: true, opacity: 0.55, depthWrite: false });
        for (const p of model.meta?.slabs ?? []) {
          if (p.mesh) continue;
          if (focusZ != null && Math.abs(p.z - focusZ) > 1e-6) continue;
          if (this.props.clipZ != null && Math.abs(p.z - this.props.clipZ) > 1e-6) continue;
          const g = new THREE.BoxGeometry(p.x1 - p.x0, p.y1 - p.y0, p.thickness);
          const mesh = new THREE.Mesh(g, smat);
          mesh.position.set((p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2, p.z - p.thickness / 2);
          this.dyn.add(mesh);
        }
      }
    } else {
      const pos: number[] = [], col: number[] = [];
      const links: number[] = [], lcol: number[] = [];
      for (const m of model.members) {
        if (!this.visible(m)) continue;
        const na = nodes.get(m.i)!, nb = nodes.get(m.j)!;
        const [pa, pb] = memberEnds(na, nb, m.offset);
        const a = { x: pa[0], y: pa[1], z: pa[2] }, b = { x: pb[0], y: pb[1], z: pb[2] };
        if (m.offset) {
          const lc = hex(this.theme === 'light' ? '#d9822b' : '#ffb547');
          links.push(na.x, na.y, na.z, a.x, a.y, a.z, nb.x, nb.y, nb.z, b.x, b.y, b.z);
          for (let q = 0; q < 4; q++) lcol.push(...lc);
        }
        const s0 = shrink / 2, s1 = 1 - shrink / 2;
        pos.push(a.x + (b.x - a.x) * s0, a.y + (b.y - a.y) * s0, a.z + (b.z - a.z) * s0, a.x + (b.x - a.x) * s1, a.y + (b.y - a.y) * s1, a.z + (b.z - a.z) * s1);
        let c = colorOf(m.id, m.kind);
        if (!inFocus(a.z, b.z)) c = this.theme === 'light' ? (c.map((v) => v * 0.25 + 0.72) as [number, number, number]) : (c.map((v) => v * 0.22) as [number, number, number]);
        col.push(...c, ...c);
      }
      this.dyn.add(this.lines(pos, col, this.props.hero ? 2.2 : this.props.clipZ != null ? 3.8 : 2.8));
      if (links.length) this.dyn.add(this.lines(links, lcol, 1.6, 0.9, true));
      const shown = model.nodes.filter((n) => (!this.visibleNodes || this.visibleNodes.has(n.id)) && (this.props.clipZ == null || Math.abs(n.z - this.props.clipZ) < 1e-6));
      const npos = new Float32Array(shown.length * 3);
      shown.forEach((n, i) => npos.set([n.x, n.y, n.z], i * 3));
      const pg = new THREE.BufferGeometry();
      pg.setAttribute('position', new THREE.BufferAttribute(npos, 3));
      this.dyn.add(new THREE.Points(pg, new THREE.PointsMaterial({ color: P.node, size: this.props.hero ? 2.5 : 3.5, sizeAttenuation: false, transparent: true, opacity: 0.7 })));
      // release markers: small circles near released ends
      if (!this.props.hero) {
        const rp: number[] = [], rc: number[] = [];
        const c = hex(this.theme === 'light' ? '#d9822b' : '#ffb547');
        for (const m of model.members) {
          const r = m.releases;
          if (!r || !this.visible(m)) continue;
          const [pa, pb] = memberEnds(nodes.get(m.i)!, nodes.get(m.j)!, m.offset);
          const a = { x: pa[0], y: pa[1], z: pa[2] }, b = { x: pb[0], y: pb[1], z: pb[2] };
          for (const [end, f] of [['i', 0.08], ['j', 0.92]] as const) {
            const rel = r[end];
            if (!rel || !(rel.M2 || rel.M3 || rel.T)) continue;
            rp.push(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f);
            rc.push(...c);
          }
        }
        if (rp.length) {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
          g.setAttribute('color', new THREE.Float32BufferAttribute(rc, 3));
          this.dyn.add(new THREE.Points(g, new THREE.PointsMaterial({ vertexColors: true, size: 9, sizeAttenuation: false })));
        }
      }
    }

    if ((!opts.extrude || this.props.clipZ != null) && opts.slabs && !this.selectionIds && !this.props.hero) {
      const fillMat = new THREE.MeshBasicMaterial({ color: P.slab, transparent: true, opacity: this.theme === 'light' ? 0.45 : 0.35, side: THREE.DoubleSide, depthWrite: false });
      const oneWayMat = fillMat.clone();
      oneWayMat.color.set(this.theme === 'light' ? '#c2e7dc' : '#276157');
      const twoWayMat = fillMat.clone();
      twoWayMat.color.set(this.theme === 'light' ? '#edddba' : '#70582c');
      const plan = this.props.clipZ != null;
      const op: number[] = [], oc: number[] = [];
      const pathPos: number[] = [], pathColors: number[] = [];
      const ec = hex(this.theme === 'light' ? '#9db1c9' : '#3c5270');
      for (const p of model.meta?.slabs ?? []) {
        if (focusZ != null && Math.abs(p.z - focusZ) > 1e-6) continue;
        if (this.props.clipZ != null && Math.abs(p.z - this.props.clipZ) > 1e-6) continue;
        const lx = p.x1 - p.x0, ly = p.y1 - p.y0;
        const cx = (p.x0 + p.x1) / 2, cy = (p.y0 + p.y1) / 2;
        const twoWay = p.type === 'two-way' || p.type === 'post-tensioned';
        const cantilever = p.type === 'cantilever';
        const alongX = p.type === 'one-way-x' || (p.type === 'plank' && lx <= ly);
        if (!p.mesh) {
          const g = new THREE.PlaneGeometry(lx, ly);
          const mesh = new THREE.Mesh(g, !plan || cantilever ? fillMat : twoWay ? twoWayMat : oneWayMat);
          mesh.position.set(cx, cy, p.z - 0.01);
          this.dyn.add(mesh);
        }
        const ins = Math.min(p.x1 - p.x0, p.y1 - p.y0) * 0.06;
        const x0 = p.x0 + ins, x1 = p.x1 - ins, y0 = p.y0 + ins, y1 = p.y1 - ins, z = p.z - 0.01;
        op.push(x0, y0, z, x1, y0, z, x1, y0, z, x1, y1, z, x1, y1, z, x0, y1, z, x0, y1, z, x0, y0, z);
        for (let q = 0; q < 8; q++) oc.push(...ec);
        if (!plan) continue;
        const label = this.tag(p.type === 'post-tensioned' || p.postTensioned ? `PT · ${p.id}` : p.id, cx, cy, p.z, `plan-slab-tag ${twoWay ? 'two-way' : cantilever ? 'cantilever' : 'one-way'}`);
        const detail = document.createElement('small');
        detail.textContent = p.type === 'plank' && p.topping != null
          ? `Topping ${+(p.topping * 100).toFixed(1)} ซม.`
          : `หนา ${+(p.thickness * 100).toFixed(1)} ซม.`;
        label.element.append(detail);
        if (p.pt) {
          detail.textContent += ` · X ${p.pt.x.layout === 'banded' ? 'B' : 'U'} ${p.pt.x.tendons} / Y ${p.pt.y.layout === 'banded' ? 'B' : 'U'} ${p.pt.y.tendons}`;
          const tendonPos: number[] = [], tendonColors: number[] = [];
          for (const [axis, tendon] of [['x', p.pt.x], ['y', p.pt.y]] as const) {
            const strokes = Math.min(7, tendon.tendons);
            const color = hex(axis === 'x' ? '#9b376e' : '#226697');
            for (let j = 0; j < strokes; j++) {
              const f = tendon.layout === 'banded' ? 0.38 + 0.24 * (j + 1) / (strokes + 1) : (j + 1) / (strokes + 1);
              const zz = p.z + 0.004;
              if (axis === 'x') {
                const yy = p.y0 + ly * f;
                tendonPos.push(x0, yy, zz, x1, yy, zz);
              } else {
                const xx = p.x0 + lx * f;
                tendonPos.push(xx, y0, zz, xx, y1, zz);
              }
              tendonColors.push(...color, ...color);
            }
          }
          if (tendonPos.length) this.dyn.add(this.lines(tendonPos, tendonColors, 1, 0.75));
        }
        this.dyn.add(label);
        if (!opts.slabLoadPaths || cantilever || p.mesh) continue;
        const pathColor = hex(twoWay
          ? this.theme === 'light' ? '#886014' : '#e8bd65'
          : this.theme === 'light' ? '#126957' : '#78d9c0');
        const segment = (ax: number, ay: number, bx: number, by: number) => {
          pathPos.push(ax, ay, p.z + 0.002, bx, by, p.z + 0.002);
          pathColors.push(...pathColor, ...pathColor);
        };
        if (twoWay) {
          const r = Math.min(lx, ly) / 2;
          const ax = lx >= ly ? p.x0 + r : cx;
          const ay = lx >= ly ? cy : p.y0 + r;
          const bx = lx >= ly ? p.x1 - r : cx;
          const by = lx >= ly ? cy : p.y1 - r;
          segment(p.x0, p.y0, ax, ay);
          segment(p.x1, p.y1, bx, by);
          segment(p.x1, p.y0, lx >= ly ? bx : ax, lx >= ly ? by : ay);
          segment(p.x0, p.y1, lx >= ly ? ax : bx, lx >= ly ? ay : by);
          if (ax !== bx || ay !== by) segment(ax, ay, bx, by);
        } else {
          const halfSpan = (alongX ? lx : ly) / 2;
          const head = Math.min(lx, ly) * 0.055;
          for (const sign of [-1, 1]) {
            const dx = alongX ? sign : 0, dy = alongX ? 0 : sign;
            const tx = cx + dx * halfSpan * 0.88, ty = cy + dy * halfSpan * 0.88;
            segment(cx, cy, tx, ty);
            segment(tx, ty, tx - dx * head - dy * head * 0.6, ty - dy * head + dx * head * 0.6);
            segment(tx, ty, tx - dx * head + dy * head * 0.6, ty - dy * head - dx * head * 0.6);
          }
        }
      }
      if (op.length) this.dyn.add(this.lines(op, oc, 1, 0.8));
      if (pathPos.length) this.dyn.add(this.lines(pathPos, pathColors, 1.8, 0.95));
    }

    if (result && display === 'deformed' && opts.extrude) {
      // extruded deflected shape: each member swept as a box section along its elastic curve
      let dmax = 0;
      for (const st of this.stations.values()) for (const d of st.defl) dmax = Math.max(dmax, Math.hypot(d[0], d[1], d[2]));
      const k = dmax > 0 ? (this.size * 0.06 * scale) / dmax : 0;
      const pos: number[] = [], col: number[] = [], idx: number[] = [];
      for (const m of model.members) {
        const st = this.stations.get(m.id);
        if (!st || !this.visible(m)) continue;
        const sec = secs.get(m.section)!;
        const bw = sec.shape?.b ?? Math.sqrt(sec.A), hd = sec.shape?.h ?? Math.sqrt(sec.A);
        const R = st.R;
        const e2 = [R[3], R[4], R[5]], e3 = [R[6], R[7], R[8]];
        const beam = m.kind !== 'column' && Math.abs(R[2]) < 0.999;
        const c2 = beam ? (m.upturn ? hd / 2 - 0.12 : -hd / 2) : 0;
        const corners = [[-hd / 2, -bw / 2], [hd / 2, -bw / 2], [hd / 2, bw / 2], [-hd / 2, bw / 2]];
        const base = pos.length / 3;
        for (let q = 0; q < st.s.length; q++) {
          const t = st.s[q], d = st.defl[q];
          const cx = st.origin[0] + R[0] * t + d[0] * k, cy = st.origin[1] + R[1] * t + d[1] * k, cz = st.origin[2] + R[2] * t + d[2] * k;
          const hc = heat(Math.hypot(d[0], d[1], d[2]) / (dmax || 1));
          for (const [a2, a3] of corners) {
            const o2 = a2 + c2;
            pos.push(cx + e2[0] * o2 + e3[0] * a3, cy + e2[1] * o2 + e3[1] * a3, cz + e2[2] * o2 + e3[2] * a3);
            col.push(...hc);
          }
        }
        for (let q = 0; q < st.s.length - 1; q++) {
          for (let f = 0; f < 4; f++) {
            const a0 = base + q * 4 + f, a1 = base + q * 4 + ((f + 1) % 4), b0 = a0 + 4, b1 = a1 + 4;
            idx.push(a0, b0, a1, a1, b0, b1);
          }
        }
        const last = base + (st.s.length - 1) * 4;
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3, last, last + 2, last + 1, last, last + 3, last + 2);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      this.dyn.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
      this.props.onLegend?.({ min: 0, max: dmax * 1000, key: 'defl' });
    } else if (result && display === 'deformed') {
      let dmax = 0;
      for (const st of this.stations.values()) for (const d of st.defl) dmax = Math.max(dmax, Math.hypot(d[0], d[1], d[2]));
      const k = dmax > 0 ? (this.size * 0.06 * scale) / dmax : 0;
      const dp: number[] = [], dc: number[] = [];
      for (const m of model.members) {
        const st = this.stations.get(m.id);
        if (!st || !this.visible(m)) continue;
        const a = { x: st.origin[0], y: st.origin[1], z: st.origin[2] };
        const R = st.R;
        for (let s = 0; s < st.s.length - 1; s++) {
          for (const q of [s, s + 1]) {
            const t = st.s[q], d = st.defl[q];
            dp.push(a.x + R[0] * t + d[0] * k, a.y + R[1] * t + d[1] * k, a.z + R[2] * t + d[2] * k);
            dc.push(...heat(Math.hypot(d[0], d[1], d[2]) / (dmax || 1)));
          }
        }
      }
      this.dyn.add(this.lines(dp, dc, 3));
      this.props.onLegend?.({ min: 0, max: dmax * 1000, key: 'defl' });
    }

    if (key) {
      const planZ = this.props.clipZ;
      const units = this.props.units ?? 'kN';
      const showValues = opts.forceValues && !this.props.hero;
      const visibleMembers = model.members.filter((m) => this.visible(m));
      const showAllValues = planZ != null || visibleMembers.length <= 60;

      const k = (this.size * 0.12 * scale) / (gmax || 1);
      const tri: number[] = [], tcol: number[] = [], edge: number[] = [], ecol: number[] = [];
      const pos3 = hex(P.pos), neg3 = hex(P.neg);
      const axis = key === 'M3' || key === 'V2' || key === 'N' ? 1 : 2;
      const sign = key === 'M3' ? -1 : 1;
      for (const m of visibleMembers) {
        const st = this.stations.get(m.id);
        if (!st) continue;
        const nb = nodes.get(m.j)!;
        const a = { x: st.origin[0], y: st.origin[1], z: st.origin[2] };
        if (!inFocus(nodes.get(m.i)!.z, nb.z)) continue;
        const R = st.R;
        const spanXY = Math.hypot(R[0], R[1]);
        const dir = planZ != null && spanXY > 1e-9
          ? [-R[1] / spanXY, R[0] / spanXY, 0]
          : [R[axis * 3], R[axis * 3 + 1], R[axis * 3 + 2]];
        const vals = st[key];
        const Pp = (q: number) => [a.x + R[0] * st.s[q], a.y + R[1] * st.s[q], planZ ?? a.z + R[2] * st.s[q]];
        const Q = (q: number) => { const p = Pp(q); const o = sign * vals[q] * k; return [p[0] + dir[0] * o, p[1] + dir[1] * o, p[2] + dir[2] * o]; };
        const pointOnly = planZ != null && spanXY <= 1e-9;
        if (showValues && vals.length && (showAllValues || selected.has(m.id))) {
          const peak = vals.reduce((best, value, i) => Math.abs(value) > Math.abs(vals[best]) ? i : best, 0);
          const [x, y, z] = pointOnly ? [nb.x, nb.y, planZ] : Q(peak);
          const magnitude = gmax ? 14 * Math.abs(vals[peak]) / gmax : 0;
          const label = this.tag(`${key} ${fmt(vals[peak] * UNIT_SYS[units].f, UNIT_SYS[units].d)} ${unitOf(units, key)}`, x, y, z!, 'force-value-tag', selected.has(m.id) ? 50 : magnitude);
          label.element.title = `${m.id} · x = ${fmt(st.s[peak], 2)} m`;
          this.dyn.add(label);
        }
        if (pointOnly || gmax === 0) continue;
        for (let q = 0; q < vals.length - 1; q++) {
          const p0 = Pp(q), p1 = Pp(q + 1), q0 = Q(q), q1 = Q(q + 1);
          const c0 = vals[q] >= 0 ? pos3 : neg3, c1 = vals[q + 1] >= 0 ? pos3 : neg3;
          tri.push(...p0, ...q0, ...p1, ...p1, ...q0, ...q1);
          tcol.push(...c0, ...c0, ...c1, ...c1, ...c0, ...c1);
          edge.push(...q0, ...q1);
          ecol.push(...c0, ...c1);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(tcol, 3));
      this.dyn.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: this.theme === 'light' ? 0.28 : 0.32, side: THREE.DoubleSide, depthWrite: false })));
      if (edge.length) this.dyn.add(this.lines(edge, ecol, 1.4, 0.9));
    }

    if (result && display === 'beam-deflection') {
      const beams = model.members.flatMap((member) => {
        const st = this.stations.get(member.id);
        if (!st || member.kind === 'column' || !this.visible(member)) return [];
        const z0 = st.defl[0]?.[2] ?? 0, z1 = st.defl.at(-1)?.[2] ?? 0;
        const values = st.defl.map((deflection, index) => deflection[2] - (z0 + (z1 - z0) * st.s[index] / st.L));
        return [{ member, st, values }];
      });
      const max = beams.reduce((abs, item) => Math.max(abs, ...item.values.map(Math.abs)), 0);
      const viewScale = max > 1e-12 ? this.size * 0.08 * scale / max : 0;
      const pos: number[] = [], col: number[] = [];
      const color = hex(this.theme === 'light' ? '#13818b' : '#5be2da');
      const planZ = this.props.clipZ;
      for (const { member, st, values } of beams) {
        const xy = Math.hypot(st.R[0], st.R[1]);
        const coord = (index: number) => {
          const t = st.s[index], offset = viewScale * values[index];
          const x = st.origin[0] + st.R[0] * t, y = st.origin[1] + st.R[1] * t, z = st.origin[2] + st.R[2] * t;
          return planZ != null && xy > 1e-9
            ? [x - st.R[1] / xy * offset, y + st.R[0] / xy * offset, planZ + 0.008]
            : [x, y, z + offset];
        };
        for (let i = 1; i < values.length; i++) { pos.push(...coord(i - 1), ...coord(i)); col.push(...color, ...color); }
        if (!values.length || (planZ == null && beams.length > 85 && !selected.has(member.id))) continue;
        const index = values.reduce((best, value, i) => Math.abs(value) > Math.abs(values[best]) ? i : best, 0);
        const [x, y, z] = coord(index);
        const magnitude = max ? 14 * Math.abs(values[index]) / max : 0;
        this.dyn.add(this.tag(`Δz ${fmt(values[index] * 1000)} mm`, x, y, z, 'force-value-tag beam-deflection-tag', selected.has(member.id) ? 50 : magnitude));
      }
      if (pos.length) this.dyn.add(this.lines(pos, col, 2.8));
      this.props.onLegend?.({ min: 0, max: max * 1000, key: 'defl' });
    }

    const { lateralCase, displacement, resultModel, slabGrid, clipZ } = this.props;
    const visibleLevel = (z: number) => clipZ == null || Math.abs(z - clipZ) < 1e-6;
    const visibleJoint = (node: Model['nodes'][number]) => visibleLevel(node.z) && (!this.visibleNodes || this.visibleNodes.has(node.id));
    if (lateralCase) {
      const forces = new Map<string, THREE.Vector3>();
      for (const load of model.nodalLoads) {
        if (load.case !== lateralCase) continue;
        const vector = forces.get(load.node) ?? new THREE.Vector3();
        forces.set(load.node, vector.add(new THREE.Vector3(load.F[0], load.F[1], model.meta?.cfdWind?.[lateralCase] ? load.F[2] : 0)));
      }
      const max = [...forces.values()].reduce((v, force) => Math.max(v, force.length()), 0);
      const units = UNIT_SYS[this.props.units ?? 'kN'];
      const positions: number[] = [], colors: number[] = [];
      const arrowColor = hex(this.theme === 'light' ? '#b45309' : '#ffc075');
      for (const [id, force] of forces) {
        const node = nodes.get(id);
        if (!node || !visibleJoint(node) || !force.lengthSq()) continue;
        const length = force.length() / max * this.size * 0.13;
        const direction = force.clone().normalize();
        const anchor = new THREE.Vector3(node.x, node.y, node.z + 0.006);
        const start = anchor.clone().addScaledVector(direction, -length);
        const neck = anchor.clone().addScaledVector(direction, -length * 0.23);
        const normal = Math.abs(direction.z) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(-direction.y, direction.x, 0).normalize();
        const left = neck.clone().addScaledVector(normal, length * 0.10);
        const right = neck.clone().addScaledVector(normal, -length * 0.10);
        positions.push(...start.toArray(), ...anchor.toArray(), ...left.toArray(), ...anchor.toArray(), ...right.toArray(), ...anchor.toArray());
        for (let i = 0; i < 6; i++) colors.push(...arrowColor);
        if (forces.size <= 100 || this.props.selectedNodes?.includes(id))
          this.dyn.add(this.tag(`${lateralCase} ${fmt(force.length() * units.f, units.d)} ${units.F}`, start.x, start.y, start.z, 'force-value-tag lateral-load-tag'));
      }
      if (positions.length) this.dyn.add(this.lines(positions, colors, 2));
    }
    if (result && displacement && resultModel) {
      const dof = { X: 0, Y: 1, Z: 2 }[displacement];
      const values = resultModel.nodes.flatMap((node, i) => visibleJoint(node) ? [{ node, value: result.disp[i * 6 + dof] }] : []);
      const max = values.reduce((v, row) => Math.max(v, Math.abs(row.value)), 0);
      const pos: number[] = [], col: number[] = [];
      for (const { node, value } of values) {
        const delta = max ? value / max * this.size * 0.08 * scale : 0;
        const x = node.x + (dof === 0 ? delta : 0), y = node.y + (dof === 1 ? delta : 0), z = node.z + (dof === 2 ? delta : 0);
        pos.push(node.x, node.y, node.z, x, y, z);
        const color = hex(value < 0 ? P.neg : P.pos);
        col.push(...color, ...color);
        const picked = this.props.selectedNodes?.includes(node.id);
        if (values.length <= 60 || picked)
          this.dyn.add(this.tag(`U${displacement} ${fmt(value * 1000)} mm`, x, y, clipZ ?? z, 'force-value-tag displacement-tag', picked ? 50 : max ? 14 * Math.abs(value) / max : 0));
      }
      if (max) this.dyn.add(this.lines(pos, col, 2));
    }
    if (slabGrid && !this.selectionIds) {
      const pos: number[] = [], col: number[] = [];
      const color = hex(this.theme === 'light' ? '#6154b4' : '#b7aaff');
      for (const slab of model.meta?.slabs ?? []) {
        if (!visibleLevel(slab.z)) continue;
        const nx = Math.min(100, Math.ceil(slab.x1 - slab.x0)), ny = Math.min(100, Math.ceil(slab.y1 - slab.y0));
        const z = slab.z + 0.004;
        for (let i = 1; i < nx; i++) {
          const x = slab.x0 + (slab.x1 - slab.x0) * i / nx;
          pos.push(x, slab.y0, z, x, slab.y1, z); col.push(...color, ...color);
        }
        for (let i = 1; i < ny; i++) {
          const y = slab.y0 + (slab.y1 - slab.y0) * i / ny;
          pos.push(slab.x0, y, z, slab.x1, y, z); col.push(...color, ...color);
        }
      }
      if (pos.length) this.dyn.add(this.lines(pos, col, 1, 0.72));
    }

    const { appliedCase, appliedMode } = this.props;
    if (appliedCase && appliedMode === 'slab' && !this.selectionIds) {
      for (const panel of model.meta?.slabs ?? []) {
        if (!visibleLevel(panel.z)) continue;
        const q = slabLoadForCase(panel, appliedCase);
        if (!q) continue;
        this.dyn.add(this.tag(`${appliedCase} ${fmt(q)} kN/m² ↓`, (panel.x0 + panel.x1) / 2, (panel.y0 + panel.y1) / 2, panel.z, 'applied-load-tag'));
      }
    }
    if (appliedCase && appliedMode === 'frame') {
      const loadsByMember = new Map<string, number[]>();
      for (let i = 0; i < model.memberLoads.length; i++) {
        const load = model.memberLoads[i];
        if (load.case !== appliedCase) continue;
        const list = loadsByMember.get(load.member) ?? [];
        list.push(i);
        loadsByMember.set(load.member, list);
      }
      const positions: number[] = [], colors: number[] = [];
      const color = hex(this.theme === 'light' ? '#922b70' : '#ff9fe2');
      for (const member of model.members) {
        const indexes = loadsByMember.get(member.id);
        if (!indexes || member.kind === 'column' || !this.visible(member)) continue;
        const a = nodes.get(member.i), b = nodes.get(member.j);
        if (!a || !b) continue;
        const [start, end] = memberEnds(a, b, member.offset);
        const at = (t: number) => start.map((v, i) => v + (end[i] - v) * t);
        for (const index of indexes) {
          const load = model.memberLoads[index];
          positions.push(...at(load.a ?? 0), ...at(load.b ?? 1));
          colors.push(...color, ...color);
        }
        const [x, y, z] = at(0.5);
        const load = model.memberLoads[indexes[0]];
        const unit = load.dir === 'T' ? 'kN·m/m' : 'kN/m';
        const description = indexes.length > 1 ? `${indexes.length} รายการ`
          : `${load.dir} ${fmt(load.w)}${load.w2 != null && load.w2 !== load.w ? `→${fmt(load.w2)}` : ''} ${unit}`;
        this.dyn.add(this.tag(`${appliedCase} · ${description}`, x, y, clipZ ?? z, 'applied-load-tag', selected.has(member.id) ? 50 : 0));
      }
      if (positions.length) this.dyn.add(this.lines(positions, colors, 4));
    }

    if (model.meta?.foundations?.length) {
      const pos: number[] = [], colors: number[] = [];
      const color = hex(this.theme === 'light' ? '#276455' : '#76dfbc');
      const segment = (a: number[], b: number[]) => { pos.push(...a, ...b); colors.push(...color, ...color); };
      for (const cap of model.meta.foundations) {
        const node = nodes.get(cap.node);
        if (!node || !visibleJoint(node)) continue;
        const layout = foundationLoads(cap, [0, 0, 0, 0, 0, 0]);
        const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
        for (let i = 0; i < 4; i++) {
          const at = (index: number, z: number) => [node.x + corners[index][0] * layout.width / 2, node.y + corners[index][1] * layout.depth / 2, z];
          const z2 = node.z - cap.thickness;
          const next = (i + 1) % 4;
          segment(at(i, node.z), at(next, node.z));
          if (clipZ == null) { segment(at(i, z2), at(next, z2)); segment(at(i, node.z), at(i, z2)); }
        }
        const pileLoads = resultModel?.analysis?.dim !== 'XY' && result?.reactions[node.id] ? foundationLoads(cap, result.reactions[node.id]) : null;
        layout.piles.forEach((pile, i) => {
          const x = node.x + pile.x, y = node.y + pile.y;
          const z = clipZ ?? node.z - cap.thickness;
          const d = cap.diameter / 2;
          segment([x - d, y, z], [x + d, y, z]);
          segment([x, y - d, z], [x, y + d, z]);
          if (clipZ == null) segment([x, y, z], [x, y, z - cap.pileLength]);
          if (pileLoads && this.props.view === 'top') this.dyn.add(this.tag(
            `P${i + 1} ${fmt(pileLoads.piles[i].force / 9.80665)} tf`, x, y, z, 'force-value-tag'));
        });
      }
      if (pos.length) this.dyn.add(this.lines(pos, colors, 2));
    }

    const reactionView = this.props.reactionView;
    if (result && reactionView) {
      const units = UNIT_SYS[this.props.units ?? 'kN'];
      const level = this.props.clipZ;
      const entries = model.nodes.flatMap((node) => {
        if (level != null && Math.abs(node.z - level) > 1e-6) return [];
        const value = result.reactions[node.id]?.[reactionView.component];
        return value == null ? [] : [{ node, value }];
      });
      const maximum = entries.reduce((max, entry) => Math.max(max, Math.abs(entry.value)), 0);
      for (const { node, value } of entries) {
        const ratio = maximum ? Math.abs(value) / maximum : 0;
        const unit = reactionView.component < 3 ? units.F : units.M;
        const label = this.tag(`${REACTION_COMPONENTS[reactionView.component]} ${fmt(value * units.f, units.d)} ${unit}`, node.x, node.y, node.z, 'joint-reaction-tag', this.props.selectedNodes?.includes(node.id) ? 50 : 14 * ratio);
        const color = value < 0 ? P.neg : P.pos;
        label.element.style.setProperty('--reaction-color', color);
        if (reactionView.mode === 'bars') {
          const bar = document.createElement('span');
          bar.className = 'joint-reaction-bar';
          bar.style.width = `${Math.round(ratio * 64)}px`;
          bar.dataset.negative = String(value < 0);
          label.element.append(bar);
        } else {
          label.element.style.background = `color-mix(in srgb, ${color} ${Math.round(ratio * 64 + 12)}%, var(--panel-solid))`;
        }
        this.dyn.add(label);
      }
    }

    if (display === 'design' && this.props.ratios) {
      const members = model.members.filter((member) => this.visible(member) && this.props.ratios!.has(member.id));
      for (const member of members) {
        if (this.props.clipZ == null && members.length > 90 && !selected.has(member.id) && this.props.designStatuses?.get(member.id) === 'ok') continue;
        const a = nodes.get(member.i)!, b = nodes.get(member.j)!;
        const ratio = this.props.ratios.get(member.id)!;
        const status = this.props.designStatuses?.get(member.id) ?? 'warn';
        this.dyn.add(this.tag(`D/C ${fmt(ratio, 2)}`, (a.x + b.x) / 2, (a.y + b.y) / 2, this.props.clipZ ?? (a.z + b.z) / 2,
          `force-value-tag design-value-tag design-value-tag--${status}`, selected.has(member.id) ? 50 : status === 'fail' ? 20 : status === 'warn' ? 10 : 0));
      }
    }

    if (this.props.drawStart) {
      const [x, y, z] = this.props.drawStart;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([x, y, z], 3));
      this.dyn.add(new THREE.Points(g, new THREE.PointsMaterial({ color: new THREE.Color(P.sel), size: 14, sizeAttenuation: false, depthTest: false })));
    }
    const marks = new Map<string, string>();
    for (const group of model.designGroups ?? []) {
      for (const id of group.members) marks.set(id, group.name);
    }
    const sectionNames = new Map(model.sections.map((sec) => [sec.id, sec.name]));
    const memberLabel = (member: Model['members'][number]) => opts.sections
      ? sectionNames.get(member.section) ?? member.section
      : member.name ?? marks.get(member.id) ?? member.id;
    if (opts.diaphragms && !this.selectionIds) {
      for (const dia of model.diaphragms ?? []) {
        const joints = dia.nodes.map((id) => nodes.get(id)).filter((node) => node && (this.props.clipZ == null || Math.abs(node.z - this.props.clipZ) < 1e-6));
        if (!joints.length) continue;
        const sum = new THREE.Vector3();
        for (const n of joints) sum.add(new THREE.Vector3(n!.x, n!.y, n!.z));
        sum.divideScalar(joints.length);
        const pos: number[] = [], colors: number[] = [];
        const c = hex('#a855f7');
        for (const n of joints) { pos.push(sum.x, sum.y, sum.z, n!.x, n!.y, n!.z); colors.push(...c, ...c); }
        this.dyn.add(this.lines(pos, colors, 1.4, 0.7, true));
        this.dyn.add(this.tag(dia.id, sum.x, sum.y, sum.z, 'plan-slab-tag'));
      }
    }
    const planZ = this.props.clipZ;
    if ((opts.memberLabels || opts.sections) && !this.props.hero) {
      for (const m of model.members) {
        if (selected.has(m.id) && selected.size <= 3) continue;
        const a = nodes.get(m.i), b = nodes.get(m.j);
        if (!a || !b) continue;
        if (this.visible(m)) this.dyn.add(this.tag(memberLabel(m), (a.x + b.x) / 2, (a.y + b.y) / 2, planZ ?? (a.z + b.z) / 2, 'member-id-tag'));
      }
    }
    for (const id of selected) {
      const m = model.members.find((x) => x.id === id);
      if (!m || !this.visible(m)) continue;
      const [pa, pb] = memberEnds(nodes.get(m.i)!, nodes.get(m.j)!, m.offset);
      const a = { x: pa[0], y: pa[1], z: pa[2] }, b = { x: pb[0], y: pb[1], z: pb[2] };
      const c = hex(P.sel);
      this.dyn.add(this.lines([a.x, a.y, a.z, b.x, b.y, b.z], [...c, ...c], 5));
      this.dyn.add(this.lines([a.x, a.y, a.z, b.x, b.y, b.z], [...c, ...c], 12, 0.22));
      if (selected.size <= 3) this.dyn.add(this.tag(memberLabel(m), (a.x + b.x) / 2, (a.y + b.y) / 2, planZ ?? (a.z + b.z) / 2, 'memtag'));
    }
    const sn = this.props.selectedNodes ?? [];
    if (sn.length) {
      const pts: number[] = [];
      for (const id of sn) { const n = nodes.get(id); if (n && (this.props.clipZ == null || Math.abs(n.z - this.props.clipZ) < 1e-6)) pts.push(n.x, n.y, n.z); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      this.dyn.add(new THREE.Points(g, new THREE.PointsMaterial({ color: new THREE.Color(P.sel), size: 12, sizeAttenuation: false, depthTest: false })));
      if (sn.length <= 3) for (const id of sn) { const n = nodes.get(id); if (n) this.dyn.add(this.tag(id, n.x, n.y, n.z, 'memtag')); }
    }
  }

  draw() {
    const r = this.renderer;
    r.setViewport(0, 0, this.w, this.h);
    r.setScissorTest(false);
    r.clear();
    r.render(this.scene, this.camera);
    this.drawLabels();
    if (!this.props?.hero && (this.props?.opts ?? defaultViewOpts).axes) {
      const s = 96;
      const dir = new THREE.Vector3().subVectors(this.camera.position, this.controls.target).normalize().multiplyScalar(4);
      this.gizmoCam.position.copy(dir);
      this.gizmoCam.lookAt(0, 0, 0);
      r.setScissorTest(true);
      r.setScissor(12, 12, s, s);
      r.setViewport(12, 12, s, s);
      r.clearDepth();
      r.render(this.gizmo, this.gizmoCam);
      r.setScissorTest(false);
    }
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.clear(this.dyn);
    this.clear(this.stat);
    this.clear(this.modalLayer);
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    document.fonts.removeEventListener('loadingdone', this.labelFontChanged);
    this.labels.remove();
    this.rubberBand.remove();
    this.snapTag.remove();
    this.selectionBox.remove();
    this.forceTip.remove();
  }
}

export default function Viewport(props: ViewportProps) {
  const host = useRef<HTMLDivElement>(null);
  const ctl = useRef<Ctl | null>(null);
  useEffect(() => {
    if (!host.current) return;
    let c: Ctl;
    try {
      c = new Ctl(host.current, !!props.hero);
    } catch {
      host.current.innerHTML = '<div style="padding:24px;color:#4f5d70">เบราว์เซอร์นี้เปิด WebGL ไม่ได้ จึงแสดงโมเดล 3 มิติไม่ได้</div>';
      return;
    }
    ctl.current = c;
    c.update(props);
    return () => { c.dispose(); ctl.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { ctl.current?.update(props); });
  return <div ref={host} style={{ position: 'absolute', inset: 0, overflow: 'hidden', zIndex: 0 }} />;
}
