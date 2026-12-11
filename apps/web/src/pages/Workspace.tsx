import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode, type SetStateAction } from 'react';
import {
  Anchor, Axis3d, Box, ChevronDown, ChevronUp, Eye, FileText, FlipVertical, FolderOpen, Footprints, Grid3x3, Hash, Layers3, LayoutGrid, Merge, Minimize2, Moon, MousePointer2,
  PanelTop, Pencil, Play, Redo2, Ruler, Save, Scissors, Sparkles, Square, SquareDashed, SquareStack, Sun, Trash2, Undo2, Unlink, Upload, Wand2, X,
} from 'lucide-react';
import {
  applyOps, memberExtreme, memberStations, CONCRETE_DESIGN_CODES, CONCRETE_DESIGN_SCOPE, defaultBuilding, designAll, emptyBuilding, canMeshSlab, findBay, findSlabGridBay, floorModel, generateBuilding, io, normalizeParams, panelEdgeLoads,
  type AnalysisLocation, type BeamDesign, type BuildingParams, type FloorShellCut, type LinearSolver, type ConcreteDesignCode, type DesignSummary, type Model, type Op, type Status,
} from '@udomstr/solver';
import { api, type Backend, type User } from '../api';
import { APP_VERSION, DEVELOPER_NAME, Logo } from '../components/Brand';
import FloatWin from '../components/FloatWin';
import { GridStoryForm, SectionsForm } from '../components/Forms';
import Inspector from '../components/Inspector';
import LateralResults, { type LateralCaseId } from '../components/LateralResults';
import LoadDefinitions from '../components/LoadDefinitions';
import { SeismicFields } from '../components/LoadFields';
import MassSourceForm from '../components/MassSourceForm';
import ResponseSpectrumPanel from '../components/ResponseSpectrumPanel';
import DptChecks from '../components/DptChecks';
import EngineeringChecks from '../components/EngineeringChecks';
import PtLayoutForm from '../components/PtLayoutForm';
import ModelFoundations from '../components/ModelFoundations';
import MemberLoads, { type AppliedLoadMode } from '../components/MemberLoads';
import MenuBar, { type Menu } from '../components/MenuBar';
import OpDialog, { type DialogKind } from '../components/OpDialog';
import { AnalysisPanel, BenchPanel, DesignPanel, GroupsPanel, LoadsPanel, MaterialsPanel, ModelPanel, ModulesPanel } from '../components/Panels';
import Report from '../components/Report';
import BuildingReport from '../components/BuildingReport';
import ResultsDock, { type DisplacementAxis, type ResultLayer, type ResultSource } from '../components/ResultsDock';
import ShellResults, { type ShellComponent } from '../components/ShellResults';
import ShellWallsForm from '../components/ShellWallsForm';
import SeismicRegulation from '../components/SeismicRegulation';
import { SlabFields, ptScope } from '../components/SlabFields';
import { continuousBeamLine } from '../lib/beamPattern';
import BeamGroups from '../components/BeamGroups';
import StoryCopy from '../components/StoryCopy';
import ModelTables from '../components/ModelTables';
import RunCases from '../components/RunCases';
import WorkflowBar, { type WorkflowStep } from '../components/WorkflowBar';
import ViewSettings from '../components/ViewSettings';
import { analysisSubset, memberReviewRows, memberStory } from '../lib/modelReview';
import { checkModel, type ModelIssue } from '../lib/checkModel';
import { useProjectHistory } from '../lib/projectHistory';
import { projectSaveTarget, useProjectAutosave, type ProjectDraft } from '../lib/projectSave';
import { gridNodeCount, MAX_NODES } from '../lib/modelSize';
import Viewport, { defaultViewOpts, type Display, type LabelDensity, type Legend, REACTION_COMPONENTS, type ReactionView, type ViewOpts, type ViewPreset, type SnapOptions } from '../components/Viewport';
import Wizard from '../components/Wizard';
import StoryPlans from '../components/StoryPlans';
import CrossCheckPanel from '../components/Checks';
import AiPanel, { type AiAction } from '../components/AiPanel';
import { NumField, Seg, SelectField } from '../components/Fields';
import { HEAT_CSS } from '../lib/colormap';
import { download, safeName } from '../lib/download';
import type { AnalysisJob, AnalysisMessage, AnalysisReply } from '../lib/analysis.worker';
import { FORCE_LABEL, fmt } from '../lib/format';
import type { Theme } from '../lib/theme';
import { UNIT_SYS, unitOf, type UnitSys } from '../lib/units';

const WindCfd = lazy(() => import('../components/WindCfd'));

type Form = 'engineeringChecks' | 'replicate' | 'beamGroups' | 'tables' | 'runCases' | 'snap' | 'diaphragm' | 'foundations' | 'modelCheck' | 'runLog' | 'designCode' | 'massSource' | 'modal' | 'spectrum' | 'spectrumSettings' | 'dptChecks' | 'shellResults' | 'shellWalls' | 'ptLayout' | 'memberLoads' | 'lateral' | 'windCfd' | 'roof' | 'loadDefinitions' | 'memberName' | 'reactions' | 'model' | 'grid' | 'materials' | 'sections' | 'loads' | 'groups' | 'analysis' | 'bench' | 'modules' | 'shortcuts' | 'about' | 'plans' | 'checks' | 'ai' | 'slabs' | 'start' | 'seismicRegulation';
type Pane = 0 | 1;
type PaneDisplay = { display: Display; displacement?: DisplacementAxis; choice: { source: ResultSource; id: string } };
const freshPane = (): PaneDisplay => ({ display: 'none', choice: { source: 'combo', id: 'U2' } });
function changePane<T>(list: [T, T], pane: Pane, value: T): [T, T] {
  return pane === 0 ? [value, list[1]] : [list[0], value];
}
type ColorMode = 'type' | 'section' | 'group' | 'custom';
type SlabDraw = { type: 'two-way' | 'one-way-x' | 'one-way-y' | 'post-tensioned'; t: number; sdl: number; ll: number };
type ViewLayout = '3d' | 'plan' | 'split';
const VIEW_LAYOUT_KEY = 'ucc.workspace.layout';
const emptyDraft: ProjectDraft = { params: emptyBuilding, ops: [], imported: null, designCode: 'eit' };
function initialViewLayout(): ViewLayout {
  try {
    const saved = localStorage.getItem(VIEW_LAYOUT_KEY);
    if (saved === '3d' || saved === 'plan' || saved === 'split') return saved;
  } catch { /* display settings can stay in memory */ }
  return window.matchMedia('(max-width: 850px)').matches ? 'plan' : 'split';
}
const PALETTE = ['#2f7fe0', '#e8613c', '#2f9e63', '#6d4ae0', '#e2a52b', '#2fa3a0', '#c2410c', '#64748b', '#d946ef', '#0ea5e9'];
const DISPLAYS: { id: Display; label: string }[] = [
  { id: 'none', label: 'Undeformed' }, { id: 'deformed', label: 'Deformed' }, { id: 'stress', label: 'Stress' },
  { id: 'M3', label: 'M3' }, { id: 'V2', label: 'V2' }, { id: 'V3', label: 'V3' }, { id: 'T', label: 'T' }, { id: 'M2', label: 'M2' }, { id: 'N', label: 'N' }, { id: 'design', label: 'Design ratio' },
];

function Tb({ icon, label, onClick, pressed, disabled, title }: { icon: ReactNode; label?: string; onClick: () => void; pressed?: boolean; disabled?: boolean; title: string }) {
  return <button className="tb" onClick={onClick} aria-pressed={pressed} disabled={disabled} title={title} aria-label={title}>{icon}{label && <span>{label}</span>}</button>;
}

function Legend({ legend, units }: { legend: Legend; units: UnitSys }) {
  const U = UNIT_SYS[units];
  if (legend.key === 'design') return <div className="view-legend design-legend">
    <span data-status="ok">ผ่าน</span><span data-status="warn">ตรวจเพิ่ม</span><span data-status="fail">ไม่ผ่าน</span><span>เทา · ยังไม่มีผล</span>
  </div>;
  const forceKey = ['N', 'V2', 'V3', 'T', 'M2', 'M3'].includes(legend.key);
  return <div className="view-legend">
    <span className="mute">{FORCE_LABEL[legend.key]}</span>
    <span className="num dim">{fmt(legend.min * (forceKey ? U.f : 1), 1)}</span>
    {forceKey ? <span className="mute">ไดอะแกรม ลบ / บวก</span> : <span style={{ width: 100, height: 8, borderRadius: 6, background: HEAT_CSS }} />}
    <span className="num dim">{fmt(legend.max * (forceKey ? U.f : 1), legend.key === 'stress' ? 2 : 1)} {unitOf(units, legend.key) || (legend.key === 'stress' ? 'MPa' : 'mm')}</span>
  </div>;
}

export default function Workspace({ user, backend, projectId, onHome, theme, setTheme }: { user: User; backend: Backend; projectId?: string; onHome: () => void; theme: Theme; setTheme: (t: Theme) => void }) {
  const { draft, setDraft, replaceDraft, canUndo, canRedo, undo: undoEdit, redo: redoEdit } = useProjectHistory(emptyDraft);
  const { params, ops, imported, designCode, engineeringChecks } = draft;
  const setField = <K extends keyof ProjectDraft>(key: K, value: SetStateAction<ProjectDraft[K]>) => {
    setDraft((current) => {
      const next = typeof value === 'function' ? (value as (value: ProjectDraft[K]) => ProjectDraft[K])(current[key]) : value;
      return next === current[key] ? current : { ...current, [key]: next };
    });
  };
  const setParams = (value: SetStateAction<BuildingParams>) => setField('params', value);
  const setOps = (value: SetStateAction<Op[]>) => setField('ops', value);
  const setDesignCode = (value: ConcreteDesignCode) => setField('designCode', value);
  const [saveTarget, setSaveTarget] = useState(() => projectSaveTarget(emptyDraft, projectId));
  const [loading, setLoading] = useState(!!projectId);
  const [loadError, setLoadError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const canSave = backend !== 'server' || user.role !== 'reviewer';
  const storage = useProjectAutosave(saveTarget, draft, !loading && !loadError && canSave);
  const [forms, setForms] = useState<Form[]>([]);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [designOn, setDesignOn] = useState(false);
  const [confirmNew, setConfirmNew] = useState<boolean | 'grid'>(false);
  const [selNodes, setSelNodes] = useState<string[]>([]);
  const [layout, setLayout] = useState<ViewLayout>(initialViewLayout);
  const [activeInSplit, setActive] = useState<Pane>(1);
  const active = layout === 'split' ? activeInSplit : layout === 'plan' ? 1 : 0;
  const showPlan = layout !== '3d';
  const show3d = layout !== 'plan';
  const openPlan = () => { setLayout((current) => current === '3d' ? 'plan' : current); setActive(1); };
  const open3d = () => { setLayout((current) => current === 'plan' ? '3d' : current); setActive(0); };
  const [densities, setDensities] = useState<[LabelDensity, LabelDensity]>(['auto', 'auto']);
  const labelDensity = densities[active];
  const setLabelDensity = (value: LabelDensity) => setDensities((state) => changePane(state, active, value));
  const [shellMesh, setShellMesh] = useState(false);
  const [shellSize, setShellSize] = useState(1);
  const [shellWinkler, setShellWinkler] = useState(0);
  const [shellRefine, setShellRefine] = useState(true);
  const [shellComponent, setShellComponent] = useState<ShellComponent>('M11');
  const [shellCut, setShellCut] = useState<FloorShellCut>();
  const [slabDraw, setSlabDraw] = useState<SlabDraw>({ type: 'two-way', t: 0.12, sdl: 0, ll: 0 });
  const [serverAi, setServerAi] = useState(false);
  const [paneDisplays, setPaneDisplays] = useState<[PaneDisplay, PaneDisplay]>(() => [freshPane(), freshPane()]);
  const { display, displacement } = paneDisplays[active];
  const setDisplay = (display: Display) => setPaneDisplays((state) => changePane(state, active, { ...state[active], display }));
  const setDisplacement = (displacement?: DisplacementAxis) => setPaneDisplays((state) => changePane(state, active, { ...state[active], displacement }));
  const resultMemory = useRef([{ case: '', combo: 'U2' }, { case: '', combo: 'U2' }]);
  const [showResults, setShowResults] = useState(true);
  const [reviewTab, setReviewTab] = useState<'summary' | 'member'>('summary');

  const [scales, setScales] = useState<[number, number]>([1, 1]);
  const scale = scales[active];
  const setScale = (value: number) => setScales((state) => changePane(state, active, value));
  const [selected, setSelected] = useState<string[]>([]);
  const [legends, setLegends] = useState<[Legend | null, Legend | null]>([null, null]);
  const [paneOpts, setPaneOpts] = useState<[ViewOpts, ViewOpts]>([{ ...defaultViewOpts, memberLabels: false }, defaultViewOpts]);
  const vopts = paneOpts[active];
  const [paneGrid, setPaneGrid] = useState<[boolean, boolean]>([false, false]);
  const [isolated, setIsolated] = useState<[boolean, boolean]>([false, false]);
  const [zoom, setZoom] = useState<[number, number]>([0, 0]);
  const [boxSelect, setBoxSelect] = useState(false);
  const [snap, setSnap] = useState<SnapOptions>({ joints: true, midpoints: true, grid: true });
  const [diaphragmName, setDiaphragmName] = useState('');
  const [beamGroups, setBeamGroups] = useState<BeamDesign[]>([]);
  const [ptTarget, setPtTarget] = useState('');
  const [appliedMode, setAppliedMode] = useState<AppliedLoadMode>('frame');
  const [loadTarget, setLoadTarget] = useState('');
  const [appliedCase, setAppliedCase] = useState('');
  const [showAppliedLoads, setShowAppliedLoads] = useState(true);
  const [lateralCase, setLateralCase] = useState<LateralCaseId>('EX');

  const [reactionView, setReactionView] = useState<ReactionView>({ component: 2, mode: 'color' });
  const [memberName, setMemberName] = useState('');
  const [nameTarget, setNameTarget] = useState<string | null>(null);
  const [runDim, setRunDim] = useState<'3D' | 'XY'>('3D');

  const [views, setViews] = useState<[ViewPreset, ViewPreset]>(['3d', 'top']);
  const [nonce, setNonce] = useState<[number, number]>([0, 0]);
  const [planZ, setPlanZ] = useState<number | null>(null);
  const [mode, setMode] = useState<'select' | 'beam' | 'column' | 'slab'>('select');
  const [drawStart, setDrawStart] = useState<[number, number, number] | null>(null);
  const [drawSize, setDrawSize] = useState<{ beam: [number, number]; column: [number, number] }>({ beam: [0.25, 0.5], column: [0.3, 0.3] });
  const [hover, setHover] = useState<[number, number, number] | null>(null);
  const [colorMode, setColorMode] = useState<ColorMode>('type');
  const [units, setUnits] = useState<UnitSys>('kN');
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [wizard, setWizard] = useState(false);
  const [report, setReport] = useState(false);
  const [buildingReport, setBuildingReport] = useState(false);
  const [importInfo, setImportInfo] = useState<{ name: string; summary: string; warnings: string[] } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const workRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (loading || loadError) return;
    const area = workRef.current;
    const shell = area?.parentElement;
    if (!area || !shell) return;
    const update = () => shell.style.setProperty('--workspace-controls-height', `${area.offsetTop}px`);
    const observer = new ResizeObserver(update);
    update();
    observer.observe(area);
    return () => observer.disconnect();
  }, [loading, loadError]);

  useEffect(() => {
    try { localStorage.setItem(VIEW_LAYOUT_KEY, layout); } catch { /* display settings can stay in memory */ }
  }, [layout]);

  useEffect(() => {
    if (!projectId) return;
    let current = true;
    api.getProject(projectId).then((p) => {
      if (!current) return;
      const next: ProjectDraft = {
        params: normalizeParams(p.params as BuildingParams & Record<string, unknown>),
        designCode: p.params.designCode === 'aci' ? 'aci' : 'eit',
        engineeringChecks: p.params.engineeringChecks,
        ops: p.ops ?? [], imported: p.model ?? null,
      };
      setSaveTarget(projectSaveTarget(next, p.id, p.updatedAt));
      replaceDraft(next);
      setLoading(false);
    }).catch((error: Error) => {
      if (!current) return;
      setLoadError(error.message);
      setLoading(false);
    });
    return () => { current = false; };
  }, [projectId, loadAttempt]);
  useEffect(() => { if (backend === 'server') api.setupStatus().then((s) => setServerAi(s.ai)); }, [backend]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3600);
    return () => clearTimeout(t);
  }, [toast]);

  // Manual geometry, generated building, or file import, followed by the saved edit operations.
  const base = useMemo(() => imported ?? generateBuilding(params), [params, imported]);
  const edited = useMemo(() => applyOps(base, ops), [base, ops]);
  const full = edited.model;
  const manual = !imported && params.modelSource === 'manual';
  const gridReady = !manual || (params.xSpans.length > 0 && params.ySpans.length > 0 && params.storyHeights.length > 0);
  const seismicSlabWarning = !!full.meta?.lateral?.seismic && !full.meta.lateral.seismic.massSource && ops.some((op) => op.op === 'slab' || op.op === 'slabDelete' || op.op === 'assignSlabLoad');
  const roofWarning = !imported && (params.gableRise ?? 0) > 0;
  const warnings = [
    ...edited.warnings,
    ...(seismicSlabWarning ? ['มวลแผ่นดินไหวยังอ้างอิงพื้นจากวิซาร์ด โปรดตรวจมวลและแรง EX/EY หลังเพิ่มหรือลบพื้น'] : []),
    ...(roofWarning ? ['โครงหลังคาจั่วใช้หน้าตัดคานเดิม คิดน้ำหนักตัวเองตาม Load Case แต่ยังไม่สร้างโหลดมุง แรงลมบนหลังคา หรือมวลแผ่นดินไหวหลังคา'] : []),
  ];
  const stories = full.meta?.stories ?? [];
  const pz = planZ ?? stories[Math.min(1, stories.length - 1)]?.z ?? 0;
  const [runLevel, setRunLevel] = useState<number | null>(null);
  const analysisLevel = runDim === 'XY' ? runLevel ?? pz : null;
  const model = useMemo(() => analysisLevel == null ? full : floorModel(full, analysisLevel), [full, analysisLevel]);
  const [runCases, setRunCases] = useState<string[] | null>(null);
  const [linearSolver, setLinearSolver] = useState<LinearSolver>('skyline');
  const [modalCount, setModalCount] = useState(0);
  const [accidentalTorsion, setAccidentalTorsion] = useState(false);
  const [secondOrderKey, setSecondOrderKey] = useState('');
  const [modeIndex, setModeIndex] = useState(0);
  const [modalPlaying, setModalPlaying] = useState(false);
  const [deformationPlaying, setDeformationPlaying] = useState(false);
  const modesToRun = runDim === 'XY' ? 0 : modalCount;
  const runAccidental = !!(modesToRun && accidentalTorsion && runDim === '3D');
  const [hadResults, setHadResults] = useState(false);
  const runModel = useMemo(() => analysisSubset(model, runCases), [model, runCases]);
  const secondOrderChoices = runDim === '3D' && runModel.members.length ? [
    ...runModel.cases.map((load) => ({ v: `case/${load.id}`, l: `Case · ${load.id}`, source: 'case' as const, id: load.id })),
    ...runModel.combos.map((load) => ({ v: `combo/${load.id}`, l: `Combo · ${load.id}`, source: 'combo' as const, id: load.id })),
  ] : [];
  const secondOrderChoice = secondOrderChoices.find((choice) => choice.v === secondOrderKey);
  const [overlayPane, setOverlayPane] = useState<Pane>(1);
  type RunRequest = { startedAt: string; source: Model; input: Model; dimension: '3D' | 'XY'; solver: LinearSolver; modal?: AnalysisJob['modal']; secondOrder?: AnalysisJob['secondOrder'] };
  const [requestedRun, setRequestedRun] = useState<RunRequest | null>(null);
  const [completedRun, setCompletedRun] = useState<{ request: RunRequest; reply: AnalysisReply } | null>(null);
  const [checked, setChecked] = useState<{ model: Model; errors: ModelIssue[] } | null>(null);
  const check = checked?.model === model ? checked : null;
  const [runLog, setRunLog] = useState<{ elapsed: number; message: string }[]>([]);
  const currentRun = requestedRun?.source === full && requestedRun.input === runModel && requestedRun.dimension === runDim
    && requestedRun.solver === linearSolver && (requestedRun.modal?.count ?? 0) === modesToRun
    && !!requestedRun.modal?.accidentalTorsion === runAccidental
    && requestedRun.secondOrder?.id === secondOrderChoice?.id && requestedRun.secondOrder?.source === secondOrderChoice?.source ? requestedRun : null;
  const resetAnalysis = () => {
    setRequestedRun(null);
    setCompletedRun(null);
    setDesignOn(false);
    closeForm('modal'); closeForm('spectrum'); setModeIndex(0); setModalPlaying(false); setDeformationPlaying(false);
    setPaneDisplays((state) => state.map((pane) => ({ ...pane, display: 'none', displacement: undefined })) as [PaneDisplay, PaneDisplay]);
    setReport(false);
    setBuildingReport(false);
  };
  const inspectModel = () => {
    const errors = checkModel(model);
    if (manual) {
      const endsByFrame = new Map<string, Set<string>>();
      for (const member of model.members) {
        const id = member.meshParent ?? member.id;
        const ends = endsByFrame.get(id) ?? new Set<string>();
        for (const joint of [member.i, member.j]) if (!ends.delete(joint)) ends.add(joint);
        endsByFrame.set(id, ends);
      }
      const inUse = new Set([...endsByFrame.values()].flatMap((ends) => [...ends]));
      const node = model.nodes.find((joint) => inUse.has(joint.id) && !stories.some((story) => Math.abs(joint.z - story.z) < 1e-6));
      if (node) errors.push({ node: node.id, message: `จุดต่อ ${node.id} อยู่ที่ ${fmt(node.z)} m นอกระดับชั้นที่กำหนด · ตรวจชิ้นส่วนหลังแก้ระดับชั้น` });
    }
    setChecked({ model, errors });
    closeForm('runLog'); closeForm('memberLoads'); closeForm('lateral'); closeForm('reactions');
    openForm('modelCheck');
  };
  const runAnalysis = () => {
    if (!check || check.errors.length) { inspectModel(); return; }
    if (!runModel.cases.length) { openForm('runCases'); setToast('เลือก Load Case อย่างน้อยหนึ่งรายการ'); return; }
    resetAnalysis();
    closeForm('modelCheck'); closeForm('runCases');
    openForm('runLog');
    setRunLog([{ elapsed: 0, message: `Check Model ผ่าน · เริ่มวิเคราะห์ ${runModel.cases.map((item) => item.id).join(', ')}` }]);
    const modal = modesToRun ? {
      count: modesToRun,
      accidentalTorsion: runAccidental,
      loads: runCases ? { cases: full.cases, nodalLoads: full.nodalLoads, memberLoads: full.memberLoads, shellLoads: full.shellLoads } : undefined,
    } : undefined;
    const secondOrder = secondOrderChoice ? { source: secondOrderChoice.source, id: secondOrderChoice.id } : undefined;
    setRequestedRun({ startedAt: new Date().toISOString(), source: full, input: runModel, dimension: runDim, solver: linearSolver, modal, secondOrder });
  };
  useEffect(() => {
    if (requestedRun && !currentRun) {
      setRequestedRun(null);
      setCompletedRun(null);
      setDesignOn(false);
      setPaneDisplays((state) => state.map((pane) => ({ ...pane, display: 'none', displacement: undefined })) as [PaneDisplay, PaneDisplay]);
      setReport(false);
      setBuildingReport(false);
      if (completedRun?.request !== requestedRun) {
        setRunLog((entries) => [...entries, { elapsed: entries.at(-1)?.elapsed ?? 0, message: 'หยุดรอบเดิมเนื่องจากโมเดลหรือการตั้งค่ารันเปลี่ยนแปลง' }]);
      }
    }
  }, [completedRun, currentRun, requestedRun]);

  useEffect(() => {
    if (!currentRun) return;
    let worker: Worker | undefined;
    let active = true;
    const started = performance.now();
    const log = (message: string) => {
      const elapsed = performance.now() - started;
      setRunLog((entries) => [...entries.slice(-299), { elapsed, message }]);
    };
    const stop = () => {
      active = false;
      window.clearTimeout(timeout);
      worker?.terminate();
    };
    const finish = (reply: AnalysisReply) => {
      if (!active) return;
      stop();
      if (reply.ok) {
        setHadResults(true);
        for (const warning of reply.a.stats.warnings) log(`คำเตือน · ${warning}`);
        log(`วิเคราะห์เสร็จ · ${reply.a.stats.equations} สมการ · ตัวคำนวณใช้ ${fmt(reply.a.stats.ms, 0)} ms`);
      } else log(`วิเคราะห์ไม่ได้ · ${reply.error}`);
      setCompletedRun({ request: currentRun, reply });
    };
    const timeout = window.setTimeout(() => finish({
      ok: false, error: 'การวิเคราะห์ใช้เวลาเกิน 90 วินาที ระบบหยุดรอบนี้แล้ว ลองรันใหม่หรือลองแบบ XY ทีละชั้น',
    }), 90_000);
    try {
      worker = new Worker(new URL('../lib/analysis.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<AnalysisMessage>) => {
        if (!active) return;
        if (data.type === 'log') log(data.message);
        else finish(data.reply);
      };
      worker.onerror = (event) => finish({ ok: false, error: event.message || 'เริ่มงานวิเคราะห์ในเบราว์เซอร์ไม่สำเร็จ' });
      worker.onmessageerror = () => finish({ ok: false, error: 'รับผลวิเคราะห์จากเบราว์เซอร์ไม่สำเร็จ' });
      worker.postMessage({ model: currentRun.input, solver: currentRun.solver, modal: currentRun.modal, secondOrder: currentRun.secondOrder } satisfies AnalysisJob);
    } catch (error) {
      finish({ ok: false, error: error instanceof Error ? error.message : String(error) });
    }
    return stop;
  }, [currentRun]);
  const reply = currentRun && completedRun?.request === currentRun ? completedRun.reply : null;
  const analysisError = reply?.ok === false ? reply.error : null;
  const analysisPending = !!currentRun && !reply;
  const staleResults = hadResults && !reply && !analysisPending;
  const stopAnalysis = () => {
    if (analysisPending) setRunLog((entries) => [...entries, { elapsed: entries.at(-1)?.elapsed ?? 0, message: 'ยกเลิกการวิเคราะห์' }]);
    resetAnalysis();
  };
  const a = reply?.ok ? reply.a : null;
  const showModal = () => {
    if (!a?.modal) return;
    closeForm('runLog');
    setModalPlaying(false);
    open3d();
    setPaneDisplays((state) => changePane(state, 0, { ...state[0], display: 'none', displacement: undefined }));
    openForm('modal');
  };
  const showSpectrum = () => { closeForm('runLog'); closeForm('modal'); setModalPlaying(false); openForm('spectrum'); };
  const configureSpectrum = () => { closeForm('spectrum'); openForm('spectrumSettings'); };
  const ds = useMemo(() => (designOn && a && !model.shells?.length ? designAll(model, a, designCode) : null), [designOn, a, model, designCode]);
  const hasShell = !!model.shells?.length;
  const designReady = !hasShell && !!a && model.combos.some((item) => item.kind === 'strength') && model.combos.every((item) => !!a.combos[item.id]);
  const startDesign = () => {
    if (hasShell) { setToast('ใช้ Design → ตรวจแรงเฉือนทะลุและมาตรฐาน สำหรับพื้น Shell'); return; }
    if (!a) { setToast('กด Run และรอผลวิเคราะห์ของโมเดลปัจจุบันก่อนออกแบบ'); return; }
    if (!model.combos.some((item) => item.kind === 'strength')) { setToast('กำหนด Load Combination ประเภทกำลัง แล้วตรวจและรันวิเคราะห์ใหม่'); return; }
    if (!designReady) { openForm('runCases'); setToast('เลือกกรณีโหลดให้ครบทุกชุดรวม แล้วรันวิเคราะห์ก่อนออกแบบ'); return; }
    closeForm('reactions'); closeForm('lateral'); closeForm('memberLoads'); closeForm('designCode'); closeForm('runLog');
    setDisplacement(undefined);
    setDesignOn(true); setDisplay('design'); setShowResults(true); setReviewOpen(true); setReviewTab('summary');
  };
  const catalog = a ? runModel : model;
  const paneResult = ({ choice, display, displacement }: PaneDisplay) => {
    const source = !catalog.combos.length ? 'case' : !catalog.cases.length ? 'combo' : choice.source;
    const options = source === 'case' ? catalog.cases : catalog.combos;
    const id = options.find((item) => item.id === choice.id)?.id ?? options[0]?.id ?? '';
    const value = (source === 'case' ? a?.cases[id] : a?.combos[id]) ?? null;
    const caption = value && (displacement ? `U${displacement} · ${id}`
      : display === 'design' ? 'ผลตรวจออกแบบ'
      : display === 'beam-deflection' ? `แอ่นตัวคาน · ${id}`
      : display === 'none' ? '' : `${display} · ${id}`);
    return { source, id, value, caption };
  };
  const { source: resultSource, id: rid, value: result } = paneResult(paneDisplays[active]);
  const selectResult = (source: ResultSource, id: string) => {
    resultMemory.current[active][source] = id;
    setPaneDisplays((state) => changePane(state, active, { ...state[active], choice: { source, id } }));
  };
  const layer: ResultLayer = display === 'design' && ds ? 'design'
    : overlayPane === active && forms.includes('reactions') && result ? 'reaction'
    : overlayPane === active && forms.includes('memberLoads') ? 'loads'
    : display === 'deformed' || display === 'beam-deflection' || displacement ? 'movement'
    : display === 'none' || display === 'design' ? 'model' : 'force';
  const chooseView = (next: Display, axis?: DisplacementAxis) => {
    if (overlayPane === active) {
      closeForm('reactions'); closeForm('lateral'); closeForm('memberLoads');
    }
    setDisplacement(axis);
    setDeformationPlaying(false);
    setDisplay(next);
    setShowResults(true);
  };
  const chooseLayer = (next: ResultLayer) => {
    if (next === 'design') { if (ds) startDesign(); else { closeForm('runLog'); openForm('designCode'); } return; }
    if (next === 'loads') { chooseView('none'); showMemberLoads(appliedMode, loadTarget); return; }
    if (next === 'reaction') { chooseView('none'); setOverlayPane(active); closeForm('lateral'); closeForm('memberLoads'); openForm('reactions'); return; }
    chooseView(next === 'force' ? 'M3' : next === 'movement' ? 'beam-deflection' : 'none');
  };
  const designStatuses = useMemo(() => {
    const statuses = new Map<string, Status>();
    for (const item of [...(ds?.beams ?? []), ...(ds?.columns ?? [])]) statuses.set(item.id, item.status);
    return statuses;
  }, [ds]);
  const ratios = useMemo(() => {
    const m = new Map<string, number>();
    ds?.beams.forEach((b) => m.set(b.id, b.ratio));
    ds?.columns.forEach((c) => m.set(c.id, c.ratio));
    return m;
  }, [ds]);
  const colors = useMemo(() => {
    const m = new Map<string, string>();
    if (colorMode === 'section') { const idx = new Map(full.sections.map((s, k) => [s.id, k])); for (const x of full.members) m.set(x.id, PALETTE[(idx.get(x.section) ?? 0) % PALETTE.length]); }
    if (colorMode === 'group') (full.designGroups ?? full.groups ?? []).forEach((g, k) => g.members.forEach((id) => m.set(id, PALETTE[k % PALETTE.length])));
    for (const x of full.members) if (x.color && (colorMode === 'custom' || colorMode === 'type')) m.set(x.id, x.color);
    return m;
  }, [full, colorMode]);

  useEffect(() => {
    const ids = new Set(full.members.map((m) => m.id));
    setSelected((s) => (s.every((x) => ids.has(x)) ? s : s.filter((x) => ids.has(x))));
    const nids = new Set(full.nodes.map((n) => n.id));
    setSelNodes((s) => (s.every((x) => nids.has(x)) ? s : s.filter((x) => nids.has(x))));
  }, [full]);
  useEffect(() => {
    if (!designOn) setPaneDisplays((state) => state.map((pane) => pane.display === 'design' ? { ...pane, display: 'none' } : pane) as [PaneDisplay, PaneDisplay]);
  }, [designOn]);

  const set = <K extends keyof BuildingParams>(k: K, v: BuildingParams[K]) => {
    const next = { ...params, [k]: v };
    if (!manual && gridNodeCount(next) > MAX_NODES && ['xSpans', 'ySpans', 'storyHeights'].includes(k)) {
      setToast(`กริดเกิน ${MAX_NODES.toLocaleString()} จุดต่อ`);
      return;
    }
    setParams(next);
  };
  const openForm = (f: Form) => setForms((x) => (x.includes(f) ? x : [...x, f]));
  const closeForm = (f: Form) => setForms((x) => x.filter((y) => y !== f));
  const openWindCfd = () => {
    setDraw('select');
    closeForm('loads'); closeForm('lateral'); closeForm('memberLoads'); closeForm('loadDefinitions');
    openForm('windCfd');
  };
  const goView = (v: ViewPreset, win: 0 | 1 = active) => { if (win === 1) return; setViews((p) => (win === 0 ? [v, p[1]] : [p[0], v])); setNonce((n) => (win === 0 ? [n[0] + 1, n[1]] : [n[0], n[1] + 1])); };
  const addOp = (input: Op) => {
    const byId = new Map(full.members.map((member) => [member.id, member]));
    if (input.op === 'columnOnBeam' && byId.get(input.member)?.meshParent) {
      setToast('กำหนดปลายเสาที่พิกัดจริงด้วยเครื่องมือวาดเสา');
      return false;
    }
    const physical = (id: string) => byId.get(id)?.meshParent ?? id;
    const o: Op = 'members' in input ? { ...input, members: [...new Set(input.members.map(physical))] }
      : 'member' in input ? { ...input, member: physical(input.member) }
        : input.op === 'merge' ? { ...input, a: physical(input.a), b: physical(input.b) } : input;
    if (o.op === 'merge' && o.a === o.b) { setToast('ช่วง mesh ที่เลือกอยู่ในคานตัวเดียวกัน'); return false; }
    const next = [...ops, o];
    const { model: candidate, warnings: w } = applyOps(base, next);
    if (o.op === 'shellWall' && o.wall && (candidate.meta?.meshErrors?.length
      || !candidate.meta?.shellWalls?.some((wall) => wall.id === o.id && JSON.stringify(wall) === JSON.stringify(o.wall)))) {
      setToast(w.at(-1) ?? 'เพิ่มผนัง Shell ไม่สำเร็จ');
      return false;
    }
    if (((o.op === 'addMember' || o.op === 'replicateStory') && candidate.members.length === full.members.length
      && candidate.meta?.slabs?.length === full.meta?.slabs?.length)
      || (o.op === 'diaphragm' && w.length > edited.warnings.length && w.at(-1)?.includes('diaphragm'))) {
      setToast(w.at(-1) ?? 'เพิ่มชิ้นส่วนไม่ได้');
      return false;
    }
    setOps(next);
    setDialog(null);
    if (['divide', 'merge', 'delete', 'columnOnBeam'].includes(o.op)) setSelected([]);
    setToast(w.length > edited.warnings.length ? w[w.length - 1] : 'แก้ไขโมเดลแล้ว · กด Run เพื่อวิเคราะห์ใหม่');
    return true;
  };
  const undo = () => {
    if (canUndo) { undoEdit(); setDrawStart(null); setPlanZ(null); setRunLevel(null); setToast('ย้อนกลับรายการล่าสุดแล้ว'); }
  };
  const redo = () => {
    if (canRedo) { redoEdit(); setDrawStart(null); setPlanZ(null); setRunLevel(null); setToast('ทำซ้ำรายการล่าสุดแล้ว'); }
  };
  const replaceModel = async (next: BuildingParams, model: Model | null = null) => {
    if (!await storage.save()) { setToast('บันทึกโมเดลปัจจุบันไม่สำเร็จ · ลองบันทึกก่อนเปลี่ยนโมเดล'); return false; }
    resetAnalysis();
    setChecked(null); setRunLog([]);
    setSaveTarget(projectSaveTarget(emptyDraft));
    replaceDraft(next === emptyBuilding && !model ? emptyDraft : { params: next, imported: model, ops: [], designCode: next.designCode ?? 'eit' });
    setImportInfo(null);
    history.replaceState(history.state, '', '#building');
    setSelected([]); setSelNodes([]); setMode('select'); setDrawStart(null);
    setForms([]); setReviewOpen(false); setDialog(null); setWizard(false); setConfirmNew(false);
    setRunDim('3D'); setHadResults(false); setRunCases(null); setPaneDisplays([freshPane(), freshPane()]); setIsolated([false, false]); setRunLevel(null); setPlanZ(null);
    setSlabDraw({ type: 'two-way', t: next.slab.t, sdl: next.sdl, ll: next.ll });
    setDrawSize({ beam: [next.beam.b, next.beam.h], column: [next.column.b, next.column.h] });
    return true;
  };
  const newBlank = () => {
    if (ops.length || imported || storage.id || params !== emptyBuilding || designCode !== 'eit') setConfirmNew(true);
    else replaceModel(emptyBuilding);
  };
  const save = async () => {
    if (!canSave) return;
    if (await storage.save(true)) setToast(backend === 'server' ? 'บันทึกขึ้น Cloudflare แล้ว' : 'บันทึกในเบราว์เซอร์นี้แล้ว (โหมดสาธิต)');
  };
  const goHome = async () => {
    if (await storage.save()) onHome();
    else setToast('ลองบันทึกอีกครั้งก่อนกลับหน้าแรก');
  };
  const appliedCaseId = full.cases.some((item) => item.id === appliedCase) ? appliedCase : full.cases[0]?.id ?? '';
  const pickAppliedSlab = forms.includes('memberLoads') && appliedMode === 'slab' && mode === 'select';
  const showMemberLoads = (kind: AppliedLoadMode, id = '') => {
    setAppliedMode(kind);
    setLoadTarget(id);
    setShowAppliedLoads(true);
    setDraw('select');
    const pane = kind === 'slab' ? 1 : active;
    setPaneDisplays((state) => changePane(state, pane, { ...state[pane], display: 'none', displacement: undefined }));
    setOverlayPane(pane);
    closeForm('reactions'); closeForm('lateral');
    if (kind === 'slab') openPlan();
    closeForm('modelCheck'); closeForm('runLog');
    openForm('memberLoads');
  };
  const onPick = (id: string | null, additive: boolean) => {
    if (id && !additive) setReviewTab('member');
    if (id && forms.includes('memberLoads') && appliedMode === 'frame' && loadTarget !== '__selection' && full.members.some((item) => item.id === id && item.kind !== 'column')) setLoadTarget(id);
    if (!id) { if (!additive) { setSelected([]); setSelNodes([]); setReviewOpen(false); } return; }
    if (!additive) setSelNodes([]);
    setSelected((s) => (additive ? (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]) : [id]));
    if (!additive && !forms.includes('memberLoads')) setReviewOpen(true);
  };
  const onPickNode = (id: string, additive: boolean) => {
    if (!additive) setSelected([]);
    setSelNodes((s) => (additive ? (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]) : [id]));
    if (!additive) { setReviewTab('member'); setReviewOpen(true); }
  };
  const drawBeam = (start: [number, number, number], end: [number, number, number]) => {
    if (Math.abs(start[2] - end[2]) > 1e-6) { setToast('จุดเริ่มและปลายคานต้องอยู่ระดับเดียวกัน'); return false; }
    return addOp({ op: 'addMember', kind: 'beam', p1: start, p2: end, size: drawSize.beam });
  };
  const onPoint = (p: [number, number, number]) => {
    if (pickAppliedSlab) {
      const panel = full.meta?.slabs?.find((item) => Math.abs(item.z - p[2]) < 1e-6
        && item.x0 <= p[0] && p[0] <= item.x1 && item.y0 <= p[1] && p[1] <= item.y1);
      if (panel) setLoadTarget(panel.id);
      else setToast('คลิกภายในแผงพื้นหรือเลือกจากรายการ');
      return;
    }
    if (mode === 'slab') {
      const mesh = shellMesh ? { size: shellSize, refine: shellRefine, winkler: shellWinkler } : undefined;
      const bay = findBay(full, p[0], p[1], p[2]) ?? (mesh ? findSlabGridBay(full, p[0], p[1]) : null);
      if (!bay) { setToast('ไม่พบคานล้อมรอบจุดนี้ คลิกภายในช่องที่มีคานครบ 4 ด้านในหน้าต่างแปลน'); return; }
      const dup = (full.meta?.slabs ?? []).some((s) => Math.abs(s.z - p[2]) < 1e-6 && s.x0 < bay.x1 - 1e-3 && s.x1 > bay.x0 + 1e-3 && s.y0 < bay.y1 - 1e-3 && s.y1 > bay.y0 + 1e-3);
      if (dup) { setToast('ช่องนี้มีพื้นอยู่แล้ว ลบได้ที่ Define › พื้น'); return; }
      const { missing } = panelEdgeLoads(full, { ...bay, z: p[2], type: slabDraw.type }, 1, '', '');
      if (missing.length && !mesh) { setToast(`ขอบรับโหลด ${missing.join(', ')} ไม่มีคานรองรับครบ`); return; }
      addOp({ op: 'slab', ...bay, z: p[2], ...slabDraw, mesh });
      return;
    }
    if (mode === 'column') {
      const below = [...stories].reverse().find((s) => s.z < p[2] - 1e-6);
      if (!below) { setToast('คลิกจุดที่ระดับชั้นที่มีชั้นอยู่ด้านล่าง เสาจะลากลงถึงชั้นล่าง'); return; }
      addOp({ op: 'addMember', kind: 'column', p1: [p[0], p[1], below.z], p2: p, size: drawSize.column });
      return;
    }
    if (!drawStart) { setDrawStart(p); return; }
    if (drawBeam(drawStart, p)) setDrawStart(p);
  };
  const setDraw = (m: 'select' | 'beam' | 'column' | 'slab') => {
    if (m !== 'select' && !gridReady) { openForm('grid'); return; }
    setMode(m); setDrawStart(null);
    if (m !== 'select') setBoxSelect(false);
    if (m !== 'select') {
      setSelected([]); setSelNodes([]); setReviewOpen(false); openPlan();
      closeForm('memberLoads'); closeForm('runLog'); closeForm('modelCheck');
    }
  };
  /** Joints the support dialog acts on: selected joints, else the base of selected columns, else every current support. */
  const supportTargets = (): { nodes: string[]; note: string } => {
    if (selNodes.length) return { nodes: selNodes, note: 'จุดต่อที่เลือก' };
    const cols = full.members.filter((m) => selected.includes(m.id) && m.kind === 'column');
    if (cols.length) {
      const zOf = (id: string) => full.nodes.find((n) => n.id === id)!.z;
      return { nodes: [...new Set(cols.map((c) => (zOf(c.i) <= zOf(c.j) ? c.i : c.j)))], note: 'ปลายล่างของเสาที่เลือก' };
    }
    return { nodes: full.supports.map((s) => s.node), note: 'จุดรองรับทั้งหมดในโมเดล' };
  };
  const supportDialog = dialog === 'support' || dialog === 'jointSpring' ? supportTargets() : undefined;
  const springAssignments = dialog === 'jointSpring' ? supportDialog?.nodes.map((id) => full.supports.find((support) => support.node === id)?.spring) : undefined;
  const firstSpring = springAssignments?.[0];
  const sharedSpring = firstSpring && springAssignments?.every((spring) => firstSpring.every((k, i) => k === (spring?.[i] ?? 0))) ? firstSpring : undefined;
  const slabsOnLevel = () => {
    const gx = full.meta?.gridX ?? [], gy = full.meta?.gridY ?? [];
    const mesh = shellMesh ? { size: shellSize, refine: shellRefine, winkler: shellWinkler } : undefined;
    const out: Op[] = [];
    const have = (b: { x0: number; x1: number; y0: number; y1: number }) => [...(full.meta?.slabs ?? []), ...out.map((o) => o as Extract<Op, { op: 'slab' }>)].some((s) => Math.abs(s.z - pz) < 1e-6 && s.x0 < b.x1 - 1e-3 && s.x1 > b.x0 + 1e-3 && s.y0 < b.y1 - 1e-3 && s.y1 > b.y0 + 1e-3);
    for (let i = 0; i < gx.length - 1; i++) for (let j = 0; j < gy.length - 1; j++) {
      const x = (gx[i].x + gx[i + 1].x) / 2, y = (gy[j].y + gy[j + 1].y) / 2;
      const bay = findBay(full, x, y, pz) ?? (mesh ? findSlabGridBay(full, x, y) : null);
      if (bay && !have(bay)) out.push({ op: 'slab', ...bay, z: pz, ...slabDraw, mesh });
    }
    if (!out.length) { setToast('ทุกช่องของชั้นนี้มีพื้นแล้ว หรือไม่มีคานล้อมครบ'); return; }
    setOps([...ops, ...out]);
    setToast(`เพิ่มพื้น ${out.length} แผงที่ชั้น ${storyName}`);
  };
  const applyAi = (act: AiAction): string => {
    const msgs: string[] = [];
    if (act.params && !imported) {
      try {
        const next = normalizeParams({ ...params, ...act.params } as BuildingParams & Record<string, unknown>);
        if (next.modelSource !== 'manual' && gridNodeCount(next) > MAX_NODES) throw new Error(`กริดเกิน ${MAX_NODES.toLocaleString()} จุดต่อ`);
        generateBuilding(next);
        setParams(next); setPlanZ(null);
        msgs.push('ปรับโมเดลแล้ว');
      } catch (e) { msgs.push(`ปรับค่าโมเดลไม่ได้: ${(e as Error).message}`); }
    }
    if (act.ops?.length) {
      const next = [...ops, ...act.ops];
      const w = applyOps(base, next).warnings.slice(edited.warnings.length);
      setOps(next);
      msgs.push(`แก้ไข ${act.ops.length} รายการ${w.length ? ` · ${w.join(' · ')}` : ''}`);
    }
    return msgs.join(' · ') || 'ไม่มีการเปลี่ยนแปลง';
  };

  const doImport = async (file: File) => {
    try {
      const text = await file.text();
      const r = io.importModel(file.name, text);
      if (!await replaceModel(emptyBuilding, r.model)) return;
      setImportInfo({ name: file.name, summary: r.summary, warnings: r.warnings });
      setNonce(([x, y]) => [x + 1, y + 1]);
    } catch (e) {
      setImportInfo({ name: file.name, summary: 'นำเข้าไม่สำเร็จ', warnings: [(e as Error).message] });
    }
  };
  const fname = safeName(full.name);
  const exportAs = (kind: string) => {
    try {
      if (['s2k', 'b2k', 'e2k', 'mgt', 'mct'].includes(kind) && full.shells?.length) {
        throw new Error('รูปแบบนี้ยังส่งออก Shell จาก UCC ไม่ได้');
      }
      if (['s2k', 'b2k', 'e2k', 'mgt', 'mct', 'dae', 'ifc'].includes(kind)) {
        const tees = new Set(full.sections.filter((section) => section.shape?.kind === 'tee').map((section) => section.id));
        if (full.members.some((member) => tees.has(member.section))) throw new Error('รูปแบบนี้ยังส่งออกหน้าตัดตัว T จาก UCC ไม่ได้');
      }
      if (['s2k', 'b2k', 'e2k', 'mgt', 'mct'].includes(kind) && full.supports.some((support) => support.spring?.some((k) => k > 0))) {
        throw new Error('ตัวส่งออกรูปแบบนี้ยังไม่รองรับความแข็งสปริงจุดต่อ บันทึกโปรเจกต์ใน UCC เพื่อเก็บโมเดลพร้อมสปริง');
      }
      switch (kind) {
        case 's2k': download(`${fname}.s2k`, io.writeS2K(full)); break;
        case 'b2k': download(`${fname}.b2k`, io.writeS2K(full, 'CSiBridge')); break;
        case 'e2k': { const w = io.writeE2K(full); download(`${fname}.e2k`, w.text); if (w.warnings.length) setToast(w.warnings[0] + (w.warnings.length > 1 ? ` (+${w.warnings.length - 1})` : '')); break; }
        case 'mgt': download(`${fname}.mgt`, io.writeMGT(full, 'Gen')); break;
        case 'mct': download(`${fname}.mct`, io.writeMGT(full, 'Civil')); break;
        case 'ifc': download(`${fname}.ifc`, io.writeIFC(full), 'application/x-step'); break;
        case 'dxf': download(`${fname}.dxf`, io.writeDXF(full, { labels: true }), 'application/dxf'); break;
        case 'safe': {
          download(`${fname} plan ${safeName(stories.find((s) => Math.abs(s.z - pz) < 1e-6)?.name ?? 'Z')}.dxf`, io.writePlanDXF(full, pz), 'application/dxf');
          if (a && result) download(`${fname} column loads.csv`, io.reactionsCSV(a.combos[full.combos.find((c) => c.kind === 'service')?.id ?? rid] ?? result), 'text/csv');
          break;
        }
        case 'dae': download(`${fname}.dae`, io.writeDAE(full), 'model/vnd.collada+xml'); break;
        case 'csv-nodes': download(`${fname} nodes.csv`, io.nodesCSV(full), 'text/csv'); break;
        case 'csv-members': download(`${fname} members.csv`, io.membersCSV(full), 'text/csv'); break;
        case 'csv-reactions': if (result) download(`${fname} reactions ${result.id}.csv`, io.reactionsCSV(result), 'text/csv'); break;
        case 'csv-forces': if (result) download(`${fname} forces ${result.id}.csv`, io.forcesCSV(model, result), 'text/csv'); break;
        case 'csv-design': if (ds) download(`${fname} design.csv`, io.designCSV(ds), 'text/csv'); break;
        case 'csv-template': download('ucc members template.csv', io.MEMBERS_TEMPLATE, 'text/csv'); break;
      }
    } catch (e) {
      setToast(`ส่งออกไม่สำเร็จ: ${(e as Error).message}`);
    }
  };

  /** Hands design-group envelopes and the selected members' demands to the member design module. */
  const sendToDesign = async () => {
    if (full.shells?.length) { setToast('ใช้ผล Shell ผ่านหน้าผลวิเคราะห์ของโมเดล'); return; }
    if (!await storage.save()) { setToast('ลองบันทึกก่อนเปิดโมดูลออกแบบ'); return; }
    const mat = full.materials[0];
    const fc = mat?.fc ?? 24, fy = mat?.fy ?? 390, fys = mat?.fys ?? 235;
    const list: unknown[] = [];
    const uid = () => Math.random().toString(36).slice(2, 9);
    const beam = (name: string, d: NonNullable<DesignSummary['beams'][number]>) => list.push({ id: uid(), kind: 'beam', name, input: { id: name, b: d.b, h: d.h, L: d.L, fc, fy, fys, mTopI: d.top.i, mTopJ: d.top.j, mTopMid: d.top.mid, mBot: d.bot, Vu: d.Vu, Tu: d.Tu, defl: d.defl } });
    const col = (name: string, c: NonNullable<DesignSummary['columns'][number]>) => list.push({ id: uid(), kind: 'column', name, input: { b: c.b, h: c.h, fc, fy, fys, Pu: c.Pu, Mu3: c.Mu3, Mu2: c.Mu2, Vu: c.Vu } });
    const d = ds ?? (a ? designAll(model, a, designCode) : null);
    for (const g of d?.groups ?? []) { if (g.beam) beam(g.name, g.beam); if (g.column) col(g.name, g.column); }
    for (const id of selected) { const b = d?.beams.find((x) => x.id === id && !x.mark); if (b) beam(id, b); const c = d?.columns.find((x) => x.id === id && !x.mark); if (c) col(id, c); }
    // footing reactions of the selected base joints go to the pile cap module
    const S = model.combos.find((c) => c.kind === 'service');
    for (const n of selNodes) {
      const rs = S && a?.combos[S.id]?.reactions[n];
      if (!rs) continue;
      let Pu = 0, Mux = 0, Muy = 0;
      for (const cb of model.combos) { const r = cb.kind !== 'service' ? a?.combos[cb.id]?.reactions[n] : undefined; if (r && r[2] > Pu) { Pu = r[2]; Mux = Math.abs(r[3]); Muy = Math.abs(r[4]); } }
      const colm = model.members.find((m) => m.kind === 'column' && (m.i === n || m.j === n));
      const sh = colm ? model.sections.find((x) => x.id === colm.section)?.shape : undefined;
      list.push({ id: uid(), kind: 'pilecap', name: `F-${n}`, input: { id: `F-${n}`, P: rs[2], Mx: Math.abs(rs[3]), My: Math.abs(rs[4]), Pu, Mux, Muy, cx: sh?.b ?? 0.4, cy: sh?.h ?? 0.4, n: 4, D: 0.3, Pa: 500, fc, fy, t: 0 } });
    }
    try { sessionStorage.setItem('ucc.design.import', JSON.stringify(list)); } catch { /* storage unavailable */ }
    location.hash = 'design';
  };
  const selMembers = full.members.filter((m) => selected.includes(m.id));
  const checkSource = useMemo(() => a && currentRun?.dimension === '3D' && hasShell && selected.length === 1
    && model.members.some((m) => m.id === selected[0] && m.kind === 'column')
    ? { model, analysis: a, memberId: selected[0], run: currentRun.startedAt } : undefined, [a, currentRun, hasShell, model, selected]);
  const selBeams = selMembers.filter((m) => m.kind !== 'column');
  const firstSec = selMembers[0] ? full.sections.find((s) => s.id === selMembers[0].section)?.shape : undefined;
  const xy = runDim === 'XY';
  const none = !selected.length;
  const levels = stories.slice(1);
  const viewLevels = stories;
  const chooseLayout = (next: ViewLayout) => { setActive(active); setLayout(next); };
  const toggle3d = () => chooseLayout(show3d ? 'plan' : 'split');
  const togglePlan = () => chooseLayout(showPlan ? '3d' : 'split');
  const stepStory = (d: 1 | -1) => { const k = viewLevels.findIndex((s) => Math.abs(s.z - pz) < 1e-6); const n = viewLevels[Math.max(0, Math.min(viewLevels.length - 1, k + d))]; if (n) setPlanZ(n.z); };
  const toggleOpt = (k: keyof ViewOpts, pane: Pane = active) => setPaneOpts((state) => {
    const opts = state[pane];
    const next = { ...opts, [k]: !(opts[k] ?? k === 'supports') };
    if (k === 'sections' && next.sections) next.memberLabels = false;
    if (k === 'memberLabels' && next.memberLabels) next.sections = false;
    return changePane(state, pane, next);
  });
  const setSlabGrid = (value: boolean, pane: Pane = active) => setPaneGrid((state) => changePane(state, pane, value));
  const focusSelection = (pane: Pane) => setZoom((state) => changePane(state, pane, state[pane] + 1));
  const focusMember = (id: string) => {
    const member = full.members.find((item) => item.id === id);
    if (!member) return;
    const story = memberStory(full, member);
    if (story) { setPlanZ(story.z); openPlan(); }
    setSelected([id]); setSelNodes([]); setReviewOpen(true); setReviewTab('member');
  };
  const focusIssue = (issue: ModelIssue) => {
    if (issue.member) {
      const member = full.members.find((item) => item.id === issue.member);
      if (member) {
        const story = memberStory(full, member);
        const nodeI = full.nodes.find((item) => item.id === member.i);
        const nodeJ = full.nodes.find((item) => item.id === member.j);
        const isPlanMember = story && nodeI && nodeJ && (member.kind === 'column' || Math.abs(nodeI.z - nodeJ.z) < 1e-6);
        focusMember(member.id);
        if (!isPlanMember) open3d();
        focusSelection(isPlanMember ? 1 : 0);
        setReviewOpen(false);
      }
    }
    if (issue.node) {
      const node = full.nodes.find((item) => item.id === issue.node);
      if (node) {
        const story = stories.find((item) => Math.abs(item.z - node.z) < 1e-6);
        if (story) { setPlanZ(story.z); openPlan(); }
        else { open3d(); }
        setSelected([]); setSelNodes([node.id]); focusSelection(story ? 1 : 0); setReviewOpen(false);
      }
    }
    if (issue.slab) {
      const slab = full.meta?.slabs?.find((item) => item.id === issue.slab);
      if (slab) { setPlanZ(slab.z); showMemberLoads('slab', slab.id); }
    }
    closeForm('modelCheck');
  };
  const focusAnalysisLocation = (location: AnalysisLocation) => {
    if ('diaphragm' in location) {
      const diaphragm = full.diaphragms?.find((item) => item.id === location.diaphragm);
      if (diaphragm?.nodes[0]) focusIssue({ node: diaphragm.nodes[0], message: '' });
    } else focusIssue({ ...location, message: '' });
    closeForm('runLog');
  };
  const renameMember = (id: string) => {
    const member = full.members.find((item) => item.id === id);
    if (!member) return;
    setNameTarget(id); setMemberName(member.name ?? ''); openForm('memberName');
  };
  const storyJoints = [...new Set(selNodes.length ? selNodes : selMembers.flatMap((member) => [member.i, member.j]))]
    .filter((id) => selNodes.length || full.nodes.some((node) => node.id === id && Math.abs(node.z - pz) < 1e-6));
  const upturnAll = selBeams.length > 0 && selBeams.every((m) => m.upturn);
  const byKind = (k: string) => full.members.filter((m) => m.kind === k).map((m) => m.id);

  const proposeBeamGroups = () => {
    const seed = ds?.beams.find((beam) => beam.id === selected[0]);
    if (!seed) { setToast('รันออกแบบแล้วเลือกคานต้นแบบหนึ่งตัว'); return; }
    if (seed.mark || seed.status !== 'ok') { setToast('เลือกคานต้นแบบที่ผ่านและยังไม่มีเบอร์กลุ่ม'); return; }
    const line = new Set(continuousBeamLine(model, seed.id));
    const layout = (d: BeamDesign) => [d.barsTopI.label, d.barsTopJ.label, d.barsBot.label, d.stirrup, d.s].join('/');
    const shape = layout(seed);
    const eligible = new Set(ds!.beams.filter((beam) => line.has(beam.id) && !beam.mark && beam.status === 'ok' && Math.abs(beam.L - seed.L) <= 0.1 * seed.L && layout(beam) === shape).map((beam) => beam.id));
    // Follow the eligible neighbors so an incompatible intervening span ends the proposed group.
    const sameLine = new Set(continuousBeamLine({ ...model, members: model.members.filter((member) => eligible.has(member.id)) }, seed.id));
    const beams = ds!.beams.filter((beam) => sameLine.has(beam.id));
    if (beams.length < 2) { setToast('ไม่พบคานแนวต่อเนื่องที่ช่วงและชุดเหล็กใกล้เคียงตามเกณฑ์'); return; }
    setBeamGroups(beams); openForm('beamGroups');
  };
  const menus: Menu[] = [
    { label: 'File', items: [
      { label: 'โมเดลว่างใหม่', run: newBlank, hint: 'Ctrl N' },
      { label: 'เริ่มจากกริดและชั้น…', run: () => { if (full.members.length || ops.length || imported) setConfirmNew('grid'); else openForm('grid'); } },
      { label: 'วิซาร์ดและอาคารตัวอย่าง…', icon: <Wand2 size={14} />, run: () => setWizard(true) },
      { label: 'เปิดโปรเจกต์… (หน้าแรก)', icon: <FolderOpen size={14} />, run: goHome },
      { label: 'บันทึก', icon: <Save size={14} />, run: save, hint: 'Ctrl S', disabled: !canSave },
      { sep: true },
      { label: 'Import', icon: <Upload size={14} />, items: [
        { label: 'SAP2000 .s2k / .$2k', run: () => fileRef.current?.click() },
        { label: 'CSiBridge .b2k / .$br (ตาราง frame)', run: () => fileRef.current?.click() },
        { label: 'ETABS .e2k', run: () => fileRef.current?.click() },
        { label: 'midas Gen .mgt / Civil .mct', run: () => fileRef.current?.click() },
        { label: 'IFC (Revit, Tekla, ArchiCAD)', run: () => fileRef.current?.click() },
        { label: 'DXF เส้นแกน (AutoCAD, SketchUp)', run: () => fileRef.current?.click() },
        { label: 'CSV ตารางชิ้นส่วน (Excel)', run: () => fileRef.current?.click() },
        { sep: true },
        { label: 'ดาวน์โหลดแม่แบบ CSV', run: () => exportAs('csv-template') },
      ] },
      { label: 'Export', items: [
        { label: 'SAP2000 .s2k', run: () => exportAs('s2k') },
        { label: 'CSiBridge .b2k', run: () => exportAs('b2k') },
        { label: 'ETABS .e2k', run: () => exportAs('e2k') },
        { label: 'SAFE: แปลนชั้น .dxf + แรงที่ฐาน .csv', run: () => exportAs('safe') },
        { label: 'midas Gen .mgt', run: () => exportAs('mgt') },
        { label: 'midas Civil .mct', run: () => exportAs('mct') },
        { sep: true },
        { label: 'IFC4 (BIM)', run: () => exportAs('ifc') },
        { label: 'DXF 3 มิติ (AutoCAD)', run: () => exportAs('dxf') },
        { label: 'DAE สำหรับ SketchUp', run: () => exportAs('dae') },
        { sep: true },
        { label: 'CSV · node', run: () => exportAs('csv-nodes') },
        { label: 'CSV · ชิ้นส่วน', run: () => exportAs('csv-members') },
        { label: `CSV · แรงปฏิกิริยา ${rid}`, run: () => exportAs('csv-reactions'), disabled: !result },
        { label: `CSV · แรงภายใน ${rid}`, run: () => exportAs('csv-forces'), disabled: !result },
        { label: 'CSV · ผลออกแบบ', run: () => exportAs('csv-design'), disabled: !ds },
      ] },
      { sep: true },
      { label: 'รายการคำนวณ (พิมพ์ / PDF)', icon: <FileText size={14} />, run: () => setReport(true), disabled: !ds },
      { label: 'กลับหน้าแรก', run: goHome },
    ] },
    { label: 'Edit', items: [
      { label: 'ย้อนกลับ', icon: <Undo2 size={14} />, run: undo, disabled: !canUndo, hint: 'Ctrl Z' },
      { label: 'ทำซ้ำ', icon: <Redo2 size={14} />, run: redo, disabled: !canRedo, hint: 'Ctrl Y' },
      { label: 'ลบ', icon: <Trash2 size={14} />, run: () => addOp({ op: 'delete', members: selected }), disabled: none, hint: 'Del' },
      { sep: true },
      { label: 'แบ่งคาน (Divide Frames)…', icon: <Scissors size={14} />, run: () => setDialog('divide'), disabled: none },
      { label: 'รวมคาน (Join Frames)', icon: <Merge size={14} />, run: () => addOp({ op: 'merge', a: selected[0], b: selected[1] }), disabled: selected.length !== 2 },
      { label: 'ทำซ้ำคาน–เสาและพื้นไปอีกชั้น…', run: () => openForm('replicate'), disabled: levels.length < 2 },
      { label: 'Mesh คาน…', icon: <Hash size={14} />, run: () => setDialog('mesh'), disabled: none },
      { label: 'แสดงตารางแบ่งพื้นในแปลน (~1 m) · สำหรับดูเท่านั้น', checked: paneGrid[1], run: () => { setSlabGrid(!paneGrid[1], 1); openPlan(); } },
    ] },
    { label: 'View', items: [
      { label: 'ซูมชิ้นส่วนที่เลือก', run: () => focusSelection(active), disabled: none && !selNodes.length },
      { label: '3-D', run: () => goView('3d'), hint: '3d' },
      { label: 'แปลน XY', run: () => goView('top'), hint: 'xy' },
      { label: 'รูปด้าน XZ', run: () => goView('front'), hint: 'xz' },
      { label: 'รูปด้าน YZ', run: () => goView('side'), hint: 'yz' },
      { sep: true },
      { label: 'หน้าต่าง 3-D', checked: show3d, run: toggle3d },
      { label: 'หน้าต่างแปลน (Plan)', checked: showPlan, run: togglePlan },
      { label: 'แปลนทุกชั้น (Story plans)…', run: () => openForm('plans') },
      { label: 'Extrude', checked: vopts.extrude, run: () => toggleOpt('extrude') },
      { label: 'Shrink', checked: vopts.shrink, run: () => toggleOpt('shrink') },
      { label: 'เส้นกริด', checked: vopts.grid, run: () => toggleOpt('grid') },
      { label: 'ระดับชั้น (Story)', checked: vopts.stories, run: () => toggleOpt('stories') },
      { label: 'แกน XYZ', checked: vopts.axes, run: () => toggleOpt('axes') },
      { label: 'ชื่อและเบอร์คาน–เสาในแปลน', checked: vopts.memberLabels, run: () => toggleOpt('memberLabels') },
      { label: 'แนวถ่ายน้ำหนักพื้น (Load Path)', checked: vopts.slabLoadPaths, run: () => toggleOpt('slabLoadPaths') },
      { label: 'แผ่นพื้น', checked: vopts.slabs, run: () => toggleOpt('slabs') },
      { label: 'สีชิ้นส่วน', items: (['type', 'section', 'group', 'custom'] as ColorMode[]).map((c) => ({ label: { type: 'ตามชนิด + สีที่ตั้ง', section: 'ตามหน้าตัด', group: 'ตามกลุ่มออกแบบ / กลุ่ม', custom: 'เฉพาะสีที่ตั้งเอง' }[c], checked: colorMode === c, run: () => setColorMode(c) })) },
      { label: 'ข้อมูลสมาชิก (Inspector)', checked: reviewOpen && reviewTab === 'member', run: () => { setReviewTab('member'); setReviewOpen(!reviewOpen || reviewTab !== 'member'); } },
      { label: theme === 'light' ? 'โหมดมืด' : 'โหมดสว่าง', run: () => setTheme(theme === 'light' ? 'dark' : 'light') },
    ] },
    { label: 'Define', items: [
      { label: 'Grid & Stories · กริดและชั้น…', run: () => openForm('grid'), disabled: !!imported },
      { label: 'วัสดุ · มาตรฐาน · น้ำหนักอาคาร…', run: () => openForm('materials') },
      { label: 'หน้าตัด (Frame Sections)…', run: () => openForm('sections') },
      { label: 'น้ำหนักบรรทุก ลม แผ่นดินไหว…', run: () => openForm('loads') },
      { label: 'แรงลม CFD 3 มิติ…', run: openWindCfd },
      { label: 'แผ่นดินไหว · คัดกรองกฎกระทรวง 2564…', run: () => { closeForm('loads'); openForm('seismicRegulation'); } },
      { label: 'Load Cases / Load Combinations…', run: () => openForm('loadDefinitions') },
      { label: 'กลุ่มชิ้นส่วน (Groups)…', run: () => openForm('groups') },
      { label: 'หลังคาจั่ว…', run: () => openForm('roof'), disabled: !!imported || manual },
      { label: 'ฐานรากและกลุ่มเสาเข็ม…', run: () => openForm('foundations') },
      { label: 'Mass Source · ที่มาของมวล…', run: () => openForm('massSource') },
      { label: 'ระบบพื้นและพื้นรายช่อง (Slabs)…', run: () => openForm('slabs') },
      { label: 'ผนังและแกน Core (Shell)…', run: () => openForm('shellWalls') },
      { label: 'โมเดลและประวัติการแก้ไข…', run: () => openForm('model') },
    ] },
    { label: 'Draw', items: [
      { label: 'เลือกชิ้นส่วน (Select)', icon: <MousePointer2 size={14} />, checked: mode === 'select', run: () => setDraw('select') },
      { label: 'วาดคาน (Draw Frame)', icon: <Pencil size={14} />, checked: mode === 'beam', run: () => setDraw('beam') },
      { label: 'วาดเสา (Quick Column)', icon: <Square size={14} />, checked: mode === 'column', run: () => setDraw('column') },
      { label: 'วาดพื้น (คลิกในช่องคาน)', icon: <SquareStack size={14} />, checked: mode === 'slab', run: () => setDraw('slab') },
      { label: 'ตั้งค่า Snap…', run: () => openForm('snap') },
      { label: 'ใส่พื้นทุกช่องของชั้นที่แสดง', run: slabsOnLevel, disabled: !full.meta?.gridX },
    ] },
    { label: 'Select', items: [
      { label: 'ตารางโมเดลและตัวกรอง…', run: () => openForm('tables') },
      { label: 'ลากกรอบเลือกในแปลน', checked: boxSelect, run: () => { setDraw('select'); setBoxSelect(!boxSelect); openPlan(); } },
      { label: 'ทั้งหมด', run: () => setSelected(full.members.map((m) => m.id)), hint: 'Ctrl A' },
      { label: 'ล้างการเลือก', run: () => { setSelected([]); setSelNodes([]); }, hint: 'Esc' },
      { label: 'จุดรองรับทั้งหมด (Joints)', run: () => { setSelected([]); setSelNodes(full.supports.map((sp) => sp.node)); setReviewTab('member'); setReviewOpen(true); } },
      { label: 'กลับการเลือก', run: () => setSelected(full.members.filter((m) => !selected.includes(m.id)).map((m) => m.id)) },
      { sep: true },
      { label: 'เสาทั้งหมด', run: () => setSelected(byKind('column')) },
      { label: 'คานทั้งหมด', run: () => setSelected(byKind('beam')) },
      { label: 'ตามชั้น', items: stories.slice(1).map((s) => ({ label: s.name, run: () => setSelected(full.members.filter((m) => { const n = full.nodes.find((x) => x.id === m.j)!; return Math.abs(n.z - s.z) < 1e-6; }).map((m) => m.id)) })) },
      { label: 'ตามหน้าตัด', items: full.sections.map((s) => ({ label: s.name, run: () => setSelected(full.members.filter((m) => m.section === s.id).map((m) => m.id)) })) },
      { label: 'ตามกลุ่ม', items: [...(full.designGroups ?? []).map((g) => ({ ...g, name: `mark ${g.name}` })), ...(full.groups ?? [])].map((g) => ({ label: g.name, run: () => setSelected(g.members) })), disabled: !(full.groups?.length || full.designGroups?.length) },
    ] },
    { label: 'Assign', items: [
      { label: 'จุดรองรับ (Joint Restraints)…', icon: <Anchor size={14} />, run: () => setDialog('support') },
      { label: 'สปริงจุดต่อ (Joint Springs)…', run: () => setDialog('jointSpring') },
      { sep: true },
      { label: 'หน้าตัด (Frame Section)…', run: () => setDialog('section'), disabled: none },
      { label: 'ปลดแรง Moment / Torsion (Releases)…', icon: <Unlink size={14} />, run: () => setDialog('release'), disabled: none },
      { label: 'คานลดระดับ (Insertion Offset)…', run: () => setDialog('drop'), disabled: !selBeams.length },
      { label: upturnAll ? 'ยกเลิกคานหงาย' : 'คานหงาย (Upturn)', icon: <FlipVertical size={14} />, run: () => addOp({ op: 'upturn', members: selBeams.map((m) => m.id), on: !upturnAll }), disabled: !selBeams.length },
      { label: 'เสาตั้งบนคาน…', run: () => setDialog('columnOnBeam'), disabled: selBeams.length !== 1 || selected.length !== 1 || xy },
      { sep: true },
      { label: 'โหลดรายคาน…', run: () => showMemberLoads('frame', selBeams.length > 1 ? '__selection' : selBeams[0]?.id) },
      { label: 'Diaphragm แบบแข็ง…', disabled: !storyJoints.length, run: () => { setDiaphragmName(`D-${stories.find((s) => s.z === pz)?.name ?? fmt(pz)}`); openForm('diaphragm'); } },
      { label: 'โหลดรายแผงพื้น…', run: () => showMemberLoads('slab') },
      { label: 'น้ำหนักแผ่บนคาน (Frame Loads)…', run: () => setDialog('lineLoad'), disabled: none },
      { label: 'บันได (ถ่ายแรงลงคาน)…', icon: <Footprints size={14} />, run: () => setDialog('stair'), disabled: !selBeams.length },
      { sep: true },
      { label: 'สีชิ้นส่วน…', run: () => setDialog('color'), disabled: none },
      { label: 'กลุ่ม (Group)…', run: () => setDialog('group'), disabled: none },
      { label: 'ตั้งชื่อชิ้นส่วน…', disabled: selected.length !== 1, run: () => {
        const member = full.members.find((item) => item.id === selected[0]);
        if (!member) return;
        setNameTarget(member.id);
        setMemberName(member.name ?? '');
        openForm('memberName');
      } },
      { label: 'เสนอแนวคานสำหรับใช้เบอร์เดียวกัน', disabled: selected.length !== 1 || selBeams.length !== 1, run: () => {
        const line = continuousBeamLine(full, selected[0]);
        if (line.length < 2) { setToast('ไม่พบคานต่อเนื่องแนวเดียวกันที่ใช้หน้าตัดและวัสดุเดียวกัน'); return; }
        setSelected(line);
        setToast(`เลือกคาน ${line.length} ชิ้นแล้ว ตรวจแนวที่เลือกก่อนตั้งกลุ่มออกแบบ`);
      } },
      { label: 'กลุ่มออกแบบ (mark B1, C1)…', run: () => setDialog('designGroup'), disabled: none },
    ] },
    { label: 'Analyze', items: [
      { label: 'ประเภทโมเดล · โครง 3D', icon: <Box size={14} />, checked: !xy, run: () => { resetAnalysis(); setRunDim('3D'); } },
      { label: 'ประเภทโมเดล · พื้น 2D ระนาบ XY', icon: <Grid3x3 size={14} />, checked: xy, run: () => { resetAnalysis(); setRunDim('XY'); setRunLevel(levels.some((story) => story.z === pz) ? pz : levels[0]?.z ?? pz); } },
      { label: 'Check Model…', run: inspectModel },
      { label: 'เลือก Load Cases ที่จะรัน…', disabled: analysisPending, run: () => openForm('runCases') },
      { label: 'รันวิเคราะห์', icon: <Play size={14} />, run: runAnalysis, disabled: analysisPending },
      { label: 'Run Log…', run: () => openForm('runLog'), disabled: !runLog.length },
      { label: 'ผล Shell · M11, M22, Mmax…', run: () => openForm('shellResults'), disabled: !hasShell },
      { label: 'คาบและรูปโหมด (Modal)…', run: showModal, disabled: !a?.modal },
      { label: 'Response Spectrum · มยผ. 1301/1302-61…', run: showSpectrum },
      { sep: true },
      { label: analysisPending ? 'ยกเลิกการวิเคราะห์' : 'ล้างผลวิเคราะห์', run: stopAnalysis, disabled: !currentRun },
      { label: 'ผลวิเคราะห์ · drift · แรงปฏิกิริยา…', run: () => openForm('analysis'), disabled: !a },
      { label: 'ตรวจสอบด้วยมือ (Hand check)…', run: () => openForm('checks'), disabled: !a },
      { label: 'Benchmark เทียบผลเฉลย…', run: () => openForm('bench') },
    ] },
    { label: 'Display', items: [
      ...DISPLAYS.map((d) => ({ label: d.label, checked: display === d.id, run: () => (d.id === 'design' ? startDesign() : chooseView(d.id)) })),
      { label: 'เล่นภาพเคลื่อนไหวรูปเสียรูป 3D', checked: deformationPlaying, disabled: xy || !result, run: () => {
        if (deformationPlaying) { setDeformationPlaying(false); return; }
        closeForm('modal'); closeForm('reactions'); closeForm('memberLoads'); closeForm('lateral');
        const choice = paneDisplays[active].choice;
        setPaneDisplays((state) => changePane(state, 0, { display: 'deformed', choice }));
        open3d(); setDeformationPlaying(true);
      } },
      { sep: true },
      { label: 'ที่มาและลูกศรแรงลม / แผ่นดินไหว…', checked: forms.includes('lateral'), run: () => {
        if (forms.includes('lateral')) closeForm('lateral');
        else {
          const available = full.cases.filter((item) => item.kind === 'wind' || item.kind === 'seismic');
          if (available.length && !available.some((item) => item.id === lateralCase)) setLateralCase(available[0].id);
          chooseView('none'); setOverlayPane(active); closeForm('reactions'); closeForm('memberLoads'); openForm('lateral');
        }
      } },
      { label: 'การเคลื่อนตัวด้านข้าง', disabled: !result, items: (['X', 'Y', 'Z'] as const).map((axis) => ({
        label: `U${axis} · mm`, checked: displacement === axis,
        run: () => chooseView('none', displacement === axis ? undefined : axis),
      })) },
      { label: 'แสดงโหลดรายคาน / พื้น…', run: () => showMemberLoads(appliedMode, loadTarget) },
      { label: 'แรงปฏิกิริยาที่จุดต่อ…', checked: forms.includes('reactions'), disabled: !result, run: () => {
        if (forms.includes('reactions')) closeForm('reactions');
        else chooseLayer('reaction');
      } },
      { label: 'ตารางโมเดลและผลวิเคราะห์…', run: () => openForm('tables') },
      { label: 'ค่าแรงสูงสุดบนชิ้นส่วน', checked: vopts.forceValues, run: () => toggleOpt('forceValues') },
      { label: 'ผลของ', items: [...catalog.combos.map((c) => ({ label: `${c.id} · ${c.name}`, checked: resultSource === 'combo' && rid === c.id, run: () => selectResult('combo', c.id) })), { sep: true }, ...catalog.cases.map((c) => ({ label: c.id, checked: resultSource === 'case' && rid === c.id, run: () => selectResult('case', c.id) }))] },
    ] },
    { label: 'Design', items: [
      { label: 'เลือกมาตรฐานออกแบบ…', run: () => { closeForm('runLog'); openForm('designCode'); } },
      { label: 'ตรวจแรงเฉือนทะลุและมาตรฐาน…', run: () => { closeForm('runLog'); openForm('engineeringChecks'); } },
      { label: 'ตรวจ Drift และเสถียรภาพตาม มยผ.…', run: () => { closeForm('runLog'); openForm('dptChecks'); }, disabled: !a },
      { label: 'รันออกแบบ (Start Design)', icon: <Ruler size={14} />, run: () => { closeForm('runLog'); openForm('designCode'); }, checked: designOn, disabled: !a },
      { label: 'ปิดผลออกแบบ', run: () => setDesignOn(false), disabled: !designOn },
      { label: 'เสนอจัดกลุ่มคานจากผลออกแบบ…', run: proposeBeamGroups, disabled: !ds || selected.length !== 1 || selBeams.length !== 1 },
      { label: 'ผลออกแบบ · ตารางกลุ่มออกแบบ (B1, C1)…', run: startDesign, disabled: !a },
      { label: 'รายการคำนวณ', icon: <FileText size={14} />, run: () => setReport(true), disabled: !ds },
      { label: 'รายงานอาคาร ไทย/อังกฤษ', icon: <FileText size={14} />, run: () => setBuildingReport(true), disabled: !a },
      { sep: true },
      { label: 'UCC Design · ส่งกลุ่มออกแบบ ชิ้นที่เลือก และฐานรากของจุดรองรับที่เลือก', run: () => sendToDesign() },
      { label: 'ผนังรับน้ำหนักสำเร็จรูป (Precast wall)', run: async () => { if (await storage.save()) location.hash = 'design-precast'; } },
    ] },
    { label: 'Options', items: [
      { label: 'หน่วยแสดงผล', items: (Object.keys(UNIT_SYS) as UnitSys[]).map((u) => ({ label: UNIT_SYS[u].label, checked: units === u, run: () => setUnits(u) })) },
      { label: 'ขนาดชิ้นส่วนที่วาด…', run: () => openForm('model') },
    ] },
    { label: 'Tools', items: [
      { label: 'ผู้ช่วย AI (Gemini)…', icon: <Sparkles size={14} />, run: () => openForm('ai') },
      { label: 'โมดูลออกแบบ…', run: () => openForm('modules') },
      { label: 'Benchmark…', run: () => openForm('bench') },
    ] },
    { label: 'Help', items: [
      { label: 'เริ่มต้นใช้งาน (5 ขั้นตอน)', run: () => openForm('start') },
      { label: 'คีย์ลัด', run: () => openForm('shortcuts') },
      { label: 'เกี่ยวกับ UCC STRUCT', run: () => openForm('about') },
    ] },
  ];

  const keyRef = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keyRef.current = (e: KeyboardEvent) => {
    if (loading || loadError) return;
    const typing = e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
    if (typing) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? redo : undo)(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
    if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); setSelected(full.members.map((m) => m.id)); return; }
    if (mod && e.key.toLowerCase() === 'n') { e.preventDefault(); newBlank(); return; }
    if (e.key === 'Escape' && reviewOpen && !dialog && !wizard && !report) { setReviewOpen(false); return; }
    if (e.key === 'Escape') { setSelected([]); setSelNodes([]); setDraw('select'); setBoxSelect(false); }
    if (e.key === 'PageUp') { e.preventDefault(); stepStory(1); }
    if (e.key === 'PageDown') { e.preventDefault(); stepStory(-1); }
    if (e.key === 'Delete' && selected.length && !dialog && !wizard) addOp({ op: 'delete', members: selected });
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const modelMenus = menus.filter((menu) => ['Edit', 'Draw', 'Select', 'Assign'].includes(menu.label));
  const workspaceMenus = menus.flatMap((menu) => {
    if (menu.label === 'Edit') return [{ label: 'Model', items: modelMenus }];
    return modelMenus.includes(menu) ? [] : [menu];
  });

  const storyName = stories.find((s) => Math.abs(s.z - pz) < 1e-6)?.name ?? fmt(pz, 2);
  const vp = (win: Pane) => {
    const pane = paneDisplays[win];
    const { value } = paneResult(pane);
    const overlay = overlayPane === win;
    const options = paneOpts[win];
    const animation = win === 0 && deformationPlaying && !forms.includes('modal') && value ? value : undefined;
    return <Viewport model={full} result={value} display={animation ? 'none' : pane.display} scale={scales[win]} selected={selected} labelDensity={densities[win]} onSelect={onPick} view={win === 1 ? 'top' : views[win]} units={units}
      modalShape={win === 0 && forms.includes('modal') ? a?.modal?.modes[modeIndex]?.displacement : undefined} modalPlaying={win === 0 && forms.includes('modal') && modalPlaying}
      animatedResult={animation}
      lateralCase={overlay && forms.includes('lateral') ? lateralCase : undefined} displacement={pane.display === 'none' ? pane.displacement : undefined}
      shellComponent={forms.includes('shellResults') ? shellComponent : undefined} shellResult={forms.includes('shellResults') ? result : undefined}
      shellCut={forms.includes('shellResults') ? shellCut : undefined}
      resultModel={model} slabGrid={paneGrid[win]} isolate={isolated[win]} zoomSelection={zoom[win]}
      appliedCase={overlay && forms.includes('memberLoads') && showAppliedLoads ? appliedCaseId : undefined} appliedMode={appliedMode}
      reactionView={overlay && forms.includes('reactions') ? reactionView : undefined} viewNonce={nonce[win]}
      onLegend={(value) => setLegends((state) => changePane(state, win, value))} opts={options} theme={theme} ratios={ratios} designStatuses={designStatuses} colors={colors}
      clipZ={win === 1 ? pz : null} mode={win === 1 && (mode !== 'select' || pickAppliedSlab) ? 'draw' : 'select'} onPoint={onPoint} drawStart={win === 1 ? drawStart : undefined}
      snap={win === 1 && (mode === 'beam' || mode === 'column') ? snap : undefined} beamPreview={win === 1 && mode === 'beam'}
      onBoxSelect={win === 1 && boxSelect && !pickAppliedSlab ? (ids, add) => { setSelNodes([]); setSelected((prev) => add ? [...new Set([...prev, ...ids])] : ids); } : undefined}
      onBeamDrag={win === 1 && mode === 'beam' ? (start, end) => { if (drawBeam(start, end)) setDrawStart(null); } : undefined}
      onHover={setHover} onActivate={() => setActive(win)} selectedNodes={selNodes} onSelectNode={onPickNode} />;
  };
  const paneSettings = (win: Pane) => <ViewSettings opts={paneOpts[win]} toggle={(key) => toggleOpt(key, win)}
    slabGrid={paneGrid[win]} onSlabGrid={() => setSlabGrid(!paneGrid[win], win)} isolate={isolated[win]} selected={!!(selected.length || selNodes.length)}
    onIsolate={() => setIsolated((state) => changePane(state, win, !state[win]))} onZoom={() => focusSelection(win)}
    onFit={() => setNonce((state) => changePane(state, win, state[win] + 1))}
    onCopy={() => { const other = win === 0 ? 1 : 0; setPaneOpts((state) => changePane(state, other, state[win])); setSlabGrid(paneGrid[win], other); }} />;
  const caption = (win: Pane) => {
    const text = paneResult(paneDisplays[win]).caption;
    return text ? <span className="vwin-caption" title={text}>{text}</span> : null;
  };
  const status = mode === 'beam' ? (drawStart ? 'คลิกปลายคานเพื่อวาดต่อ · Esc เพื่อจบ' : 'ลากจากต้นถึงปลายคาน หรือคลิกสองจุดบนแปลน')
    : mode === 'column' ? 'วาดเสา: คลิกจุดในหน้าต่างแปลน เสาจะลากลงถึงชั้นล่าง'
    : mode === 'slab' ? 'วาดพื้น: คลิกภายในช่องที่มีคานล้อมรอบในหน้าต่างแปลน · Esc เพื่อจบ'
    : boxSelect ? 'ลากกรอบบนแปลนเพื่อเลือกสมาชิกทั้งชิ้น · Shift เพื่อเพิ่ม · Esc เพื่อออก'
    : selected.length ? `เลือก ${selected.length} ชิ้นส่วน` : selNodes.length ? `เลือก ${selNodes.length} จุดต่อ` : 'คลิกชิ้นส่วนหรือจุดต่อเพื่อดูข้อมูล · Shift/Ctrl เลือกเพิ่ม · PageUp/PageDown เปลี่ยนชั้น';

  const workflow: WorkflowStep[] = [
    { label: 'กริดและชั้น', status: gridReady ? 'ready' : 'attention', onClick: () => openForm('grid'), disabled: !!imported },
    { label: 'วัสดุและหน้าตัด', onClick: () => openForm('sections') },
    { label: 'วาดโมเดล', status: full.members.length ? 'ready' : undefined, onClick: () => setDraw('beam') },
    { label: 'น้ำหนัก', onClick: () => openForm('loads') },
    { label: 'Check', status: check?.errors.length ? 'attention' : check ? 'ready' : undefined, onClick: inspectModel },
    { label: 'Run', status: a ? 'ready' : staleResults || analysisError ? 'attention' : undefined, onClick: runAnalysis, disabled: analysisPending },
    { label: 'ผลวิเคราะห์', onClick: () => chooseLayer('force'), disabled: !a },
    { label: 'ออกแบบ', status: ds ? 'ready' : undefined, onClick: () => { closeForm('runLog'); openForm('designCode'); }, disabled: !a },
    { label: 'รายงาน', onClick: () => setReport(true), disabled: !ds },
  ];

  if (loading || loadError) return <main className="project-loading">
    {loading ? <span role="status">กำลังเปิดโปรเจกต์…</span> : <>
      <p role="alert">เปิดโปรเจกต์ไม่สำเร็จ · {loadError}</p>
      <button className="btn" onClick={onHome}>กลับหน้าแรก</button>
      <button className="btn btn-primary" onClick={() => { setLoadError(''); setLoading(true); setLoadAttempt((n) => n + 1); }}>ลองเปิดใหม่</button>
    </>}
  </main>;

  return (
    <div className={`app-shell${showResults ? ' with-results' : ''}`}>
      <div className="titlebar">
        <button className="icon-btn" style={{ width: 30, height: 28 }} onClick={goHome} aria-label="กลับหน้าแรก" title="กลับหน้าแรก"><Logo size={22} /></button>
        <strong style={{ fontFamily: 'var(--display)' }}>UCC STRUCT</strong>
        <span className="titlebar-project mute" title={imported ? imported.name : params.name}>{imported ? imported.name : params.name}{imported && <span className="chip" style={{ marginLeft: 8, height: 22 }}>นำเข้า</span>}</span>
        {a ? <span className="chip ok" style={{ height: 24 }}><span className="dot" />{xy ? `วิเคราะห์ XY · ${stories.find((story) => story.z === analysisLevel)?.name ?? analysisLevel}` : 'วิเคราะห์ 3D'}<span className="titlebar-stats">· <span className="num">{a.stats.equations}</span> สมการ · <span className="num">{fmt(a.stats.ms + (ds?.ms ?? 0), 0)} ms</span></span></span>
          : <span className={`chip ${analysisError ? 'bad' : 'acc'}`} style={{ height: 24 }}><span className="dot" />{analysisPending ? 'กำลังวิเคราะห์' : analysisError ? 'วิเคราะห์ไม่ได้' : staleResults ? 'แก้โมเดลแล้ว · รอรันใหม่' : 'รอกด Run'}</span>}
        <span className={`chip titlebar-backend ${backend === 'server' ? 'acc' : 'warn'}`} style={{ height: 24 }}>{backend === 'server' ? 'Cloudflare' : 'โหมดสาธิต'}</span>
        <button className="icon-btn" style={{ width: 30, height: 28 }} onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label="สลับโหมดสว่าง/มืด" title="สลับโหมดสว่าง/มืด">{theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}</button>
        <span title={`${user.name}`} style={{ width: 26, height: 26, borderRadius: '50%', background: 'var(--acc-soft)', color: 'var(--acc)', display: 'grid', placeItems: 'center', fontWeight: 600, fontSize: 13 }}>{user.name.slice(0, 1)}</span>
      </div>
      <MenuBar menus={workspaceMenus} />
      <div className="toolbar" role="toolbar" aria-label="แถบเครื่องมือ">
        <Tb icon={<Grid3x3 size={16} />} label="กริดและชั้น" title="กำหนดกริดและชั้น" disabled={!!imported} onClick={() => openForm('grid')} />
        <Tb icon={<Wand2 size={16} />} title="วิซาร์ดและอาคารตัวอย่าง" onClick={() => setWizard(true)} />
        <Tb icon={<Upload size={16} />} title="Import ไฟล์" onClick={() => fileRef.current?.click()} />
        <Tb icon={<Save size={16} />} title="บันทึก" onClick={save} disabled={!canSave} />
        <Tb icon={<Undo2 size={16} />} title="ย้อนกลับ" onClick={undo} disabled={!canUndo} />
        <Tb icon={<Redo2 size={16} />} title="ทำซ้ำ" onClick={redo} disabled={!canRedo} />
        <span className="tb-sep" />
        <select className="tb-select" aria-label="ประเภทโมเดลวิเคราะห์" value={runDim} onChange={(e) => {
          resetAnalysis();
          const dimension = e.target.value as '3D' | 'XY';
          setRunDim(dimension);
          if (dimension === 'XY') setRunLevel(levels.some((story) => story.z === pz) ? pz : levels[0]?.z ?? pz);
        }}><option value="3D">โครง 3D</option><option value="XY">พื้น 2D (XY)</option></select>
        {xy && <select className="tb-select" aria-label="ชั้นสำหรับวิเคราะห์ XY" value={analysisLevel ?? ''} onChange={(e) => { resetAnalysis(); setRunLevel(Number(e.target.value)); }}>
          {levels.map((st) => <option key={st.z} value={st.z}>{st.name}</option>)}
        </select>}
        <Tb icon={<FileText size={16} />} label="Check Model" title="ตรวจโมเดล" onClick={inspectModel} />
        <Tb icon={<Play size={16} />} label="Run" title="รันวิเคราะห์" onClick={runAnalysis} disabled={analysisPending} />
        {runLog.length > 0 && <Tb icon={<FileText size={16} />} label="Run Log" title="ดูบันทึกการวิเคราะห์" onClick={() => { closeForm('modelCheck'); openForm('runLog'); }} />}
        {currentRun && <Tb icon={analysisPending ? <Square size={14} /> : <Trash2 size={14} />} label={analysisPending ? 'ยกเลิก' : 'ล้างผล'} title={analysisPending ? 'ยกเลิกการวิเคราะห์' : 'ล้างผลวิเคราะห์'} onClick={stopAnalysis} />}
        <select className="tb-select" aria-label="ชั้นสำหรับดูแปลน" value={pz} onChange={(e) => setPlanZ(parseFloat(e.target.value))}>
          {stories.slice(1).map((s) => <option key={s.name} value={s.z}>{s.name} +{fmt(s.z, 2)}</option>)}
        </select>
        <button className={`tb ${designOn ? '' : 'tb-primary'}`} aria-pressed={designOn} disabled={!a} title="เลือกมาตรฐานและรันออกแบบ" onClick={() => { closeForm('runLog'); openForm('designCode'); }}><Ruler size={16} /><span>ออกแบบ</span></button>
        <Tb icon={<FileText size={16} />} title="รายการคำนวณ" onClick={() => setReport(true)} disabled={!ds} />
        <span className="tb-sep" />
        {(['3d', 'top', 'front', 'side'] as ViewPreset[]).map((v) => <Tb key={v} icon={null} label={{ '3d': '3-d', top: 'xy', front: 'xz', side: 'yz' }[v]} title={`มุมมอง ${v} ในหน้าต่างที่เลือก`} disabled={active === 1} pressed={views[active] === v} onClick={() => goView(v)} />)}
        <Tb icon={<Layers3 size={16} />} title="แปลนทุกชั้น" onClick={() => openForm('plans')} />
        <span className="tb-sep" />
        <Tb icon={<Box size={16} />} title="Extrude" pressed={vopts.extrude} onClick={() => toggleOpt('extrude')} />
        <Tb icon={<Minimize2 size={16} />} title="Shrink" pressed={vopts.shrink} onClick={() => toggleOpt('shrink')} />
        <Tb icon={<Hash size={16} />} title="เส้นกริด" pressed={vopts.grid} onClick={() => toggleOpt('grid')} />
        <Tb icon={<Layers3 size={16} />} title="ระดับชั้น" pressed={vopts.stories} onClick={() => toggleOpt('stories')} />
        <Tb icon={<Axis3d size={16} />} title="แกน XYZ" pressed={vopts.axes} onClick={() => toggleOpt('axes')} />
        <span className="tb-sep" />
        <Tb icon={<LayoutGrid size={16} />} label="ผลวิเคราะห์" title="เปิดหรือปิดแท็บผลวิเคราะห์" pressed={showResults} onClick={() => setShowResults(!showResults)} />
        <span className="tb-sep" />
        <Tb icon={<Sparkles size={16} />} label="AI" title="ผู้ช่วย AI (Gemini)" onClick={() => openForm('ai')} />
        <Tb icon={<FileText size={16} />} label="ตาราง" title="ตารางโมเดลและผลวิเคราะห์" onClick={() => openForm('tables')} />
      </div>

      <WorkflowBar steps={workflow} />
      {showResults && <ResultsDock model={catalog} ready={!!a} layer={layer} display={display} axis={displacement} source={resultSource} pane={active === 1 ? 'แปลน 2D' : '3-D / รูปด้าน'}
        resultId={rid} scale={scale} showValues={!!vopts.forceValues} labelDensity={labelDensity} onLabelDensity={setLabelDensity} onLayer={chooseLayer} onDisplay={(value) => chooseView(value)}
        onAxis={(axis) => axis === 'beam' ? chooseView('beam-deflection') : chooseView(axis ? 'none' : 'deformed', axis)}
        onSource={(source) => {
          resultMemory.current[active][resultSource] = rid;
          const options = source === 'case' ? catalog.cases : catalog.combos;
          const choice = options.find((option) => option.id === resultMemory.current[active][source]) ?? options[0];
          if (choice) selectResult(source, choice.id);
        }}
        onResult={(id) => selectResult(resultSource, id)} onScale={setScale} onValues={() => toggleOpt('forceValues')} />}

      <div ref={workRef} className="work">
        <div className="lefttools" role="toolbar" aria-label="เครื่องมือวาดและแก้ไข" aria-orientation="vertical">
          <Tb icon={<MousePointer2 size={17} />} title="เลือก (Esc)" pressed={mode === 'select'} onClick={() => setDraw('select')} />
          <Tb icon={<SquareDashed size={17} />} title="ลากกรอบเลือกในแปลน" pressed={boxSelect} onClick={() => { setDraw('select'); setBoxSelect(!boxSelect); openPlan(); }} />
          <Tb icon={<Pencil size={17} />} title="วาดคาน" pressed={mode === 'beam'} onClick={() => setDraw('beam')} />
          <Tb icon={<Square size={17} />} title="วาดเสา" pressed={mode === 'column'} onClick={() => setDraw('column')} />
          <Tb icon={<SquareStack size={17} />} title="วาดพื้น (คลิกในช่องคาน)" pressed={mode === 'slab'} onClick={() => setDraw('slab')} />
          <Tb icon={<Anchor size={17} />} title="จุดรองรับ" onClick={() => setDialog('support')} />
          <Tb icon={<Layers3 size={17} />} title="กำหนดโหลดรายคานและพื้น" disabled={!full.members.length} onClick={() => showMemberLoads(appliedMode, appliedMode === 'frame' && selBeams.length ? (selBeams.length > 1 ? '__selection' : selBeams[0].id) : loadTarget)} />
          <span className="tb-sep" style={{ width: 22, height: 1, margin: '4px auto' }} />
          <Tb icon={<Scissors size={17} />} title="แบ่งคาน" disabled={none} onClick={() => setDialog('divide')} />
          <Tb icon={<Merge size={17} />} title="รวมคาน (เลือก 2 ชิ้น)" disabled={selected.length !== 2} onClick={() => addOp({ op: 'merge', a: selected[0], b: selected[1] })} />
          <Tb icon={<Unlink size={17} />} title="ปลดแรง" disabled={none} onClick={() => setDialog('release')} />
          <Tb icon={<SquareDashed size={17} />} title="คานลดระดับ" disabled={!selBeams.length} onClick={() => setDialog('drop')} />
          <Tb icon={<FlipVertical size={17} />} title="คานหงาย" disabled={!selBeams.length} pressed={upturnAll} onClick={() => addOp({ op: 'upturn', members: selBeams.map((m) => m.id), on: !upturnAll })} />
          <Tb icon={<Footprints size={17} />} title="บันได" disabled={!selBeams.length} onClick={() => setDialog('stair')} />
          <Tb icon={<Eye size={17} />} title="สีชิ้นส่วน" disabled={none} onClick={() => setDialog('color')} />
          <Tb icon={<Trash2 size={17} />} title="ลบ (Del)" disabled={none} onClick={() => addOp({ op: 'delete', members: selected })} />
        </div>

        <div className={`windows${layout === 'split' ? ' windows--split' : ''}`}>
          <div className="workspace-views">
            <div className="seg view-switch" role="group" aria-label="มุมมองโมเดล">
              <button type="button" aria-pressed={layout === 'plan'} onClick={() => chooseLayout('plan')}>แปลน 2D</button>
              <button type="button" aria-pressed={layout === '3d'} onClick={() => chooseLayout('3d')}>3D</button>
              <button type="button" aria-pressed={layout === 'split'} onClick={() => chooseLayout('split')}>2D + 3D</button>
            </div>
            <Tb icon={<PanelTop size={16} />} label="ข้อมูลสมาชิก" title="เปิดข้อมูลสมาชิก" pressed={reviewOpen && reviewTab === 'member'} onClick={() => { setReviewOpen(!reviewOpen || reviewTab !== 'member'); setReviewTab('member'); }} />
            {ds && <Tb icon={<Ruler size={15} />} label="ผลออกแบบ" title="เปิดสรุปผลออกแบบ" pressed={reviewOpen && reviewTab === 'summary'} onClick={() => { setReviewOpen(!reviewOpen || reviewTab !== 'summary'); setReviewTab('summary'); }} />}
          </div>
          {show3d && (
            <div key="win-3d" className={`vwin ${active === 0 ? 'active' : ''}`} onPointerDown={() => setActive(0)}>
              <div className="vwin-title"><span>{{ '3d': '3-D View', top: 'X-Y Plan', front: 'X-Z Elevation', side: 'Y-Z Elevation' }[views[0]]}</span>{caption(0)}{paneSettings(0)}
                <button className="icon-btn view-close" type="button" aria-label="ปิดมุมมอง 3D" onClick={() => chooseLayout('plan')}><X size={14} /></button>
              </div>
              <div className="vwin-body">{vp(0)}{!gridReady && !showPlan && <div className="blank-plan"><button className="btn btn-primary" onClick={() => openForm('grid')}>สร้างกริดและชั้น</button></div>}</div>
              {legends[0] && <Legend legend={legends[0]} units={units} />}
            </div>
          )}
          {showPlan && (
            <div key="win-plan" className={`vwin ${active === 1 ? 'active' : ''}`} onPointerDown={() => setActive(1)}>
              <div className="vwin-title" style={{ gap: 6 }}>
                <span>Plan View</span>
                <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => stepStory(-1)} aria-label="ชั้นล่าง (PageDown)" title="ชั้นล่าง (PageDown)"><ChevronDown size={14} /></button>
                <select className="tb-select" style={{ height: 22, minWidth: 0 }} aria-label="ชั้นในหน้าต่างแปลน" value={pz} onChange={(e) => setPlanZ(parseFloat(e.target.value))}>
                  {viewLevels.map((st) => <option key={st.name} value={st.z}>{st.name} +{fmt(st.z, 2)}</option>)}
                </select>
                <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => stepStory(1)} aria-label="ชั้นบน (PageUp)" title="ชั้นบน (PageUp)"><ChevronUp size={14} /></button>
                <button className="tb" style={{ height: 22 }} aria-pressed={!!paneOpts[1].slabLoadPaths} disabled={!paneOpts[1].slabs} onClick={() => toggleOpt('slabLoadPaths', 1)}>Load Path</button>
                {caption(1)}{paneSettings(1)}
                <button className="icon-btn view-close" type="button" aria-label="ปิดแปลน 2D" onClick={() => chooseLayout('3d')}><X size={14} /></button>
              </div>
              <div className="vwin-body">{vp(1)}{!gridReady && <div className="blank-plan"><button className="btn btn-primary" onClick={() => openForm('grid')}>สร้างกริดและชั้น</button></div>}</div>
              {legends[1] && <Legend legend={legends[1]} units={units} />}
            </div>
          )}
        </div>

      </div>

      {reviewOpen && <FloatWin centered width={460} title={ds && reviewTab === 'summary' ? 'สรุปผลออกแบบ' : 'ข้อมูลสมาชิก'} onClose={() => setReviewOpen(false)}>
        {ds && <div className="seg" role="group" aria-label="การตรวจผลออกแบบ">
          <button aria-pressed={reviewTab === 'summary'} onClick={() => setReviewTab('summary')}>สรุปผล</button>
          <button aria-pressed={reviewTab === 'member'} onClick={() => setReviewTab('member')}>รายละเอียดสมาชิก</button>
        </div>}
        {ds && reviewTab === 'summary' ? <div className="design-review__body">
          <DesignPanel ds={ds} names={full.members} onPick={(ids) => { setSelected(ids); setSelNodes([]); setReviewTab('member'); }} onReport={() => setReport(true)} />
        </div> : <Inspector model={full} analysisModel={model} onRename={renameMember} onLoads={(id) => showMemberLoads('frame', id)} result={result} design={ds}
          selected={selected} onSelect={setSelected} units={units} selectedNodes={selNodes} onSelectNodes={setSelNodes} onDesign={a ? startDesign : undefined} />}
      </FloatWin>}

      <div className="statusbar" role="status">
        <span className="statusbar-message" title={status}>{status}</span>
        {storage.status === 'error' ? <button className="tb save-indicator err" title={storage.error} onClick={save}>บันทึกไม่สำเร็จ · ลองอีกครั้ง</button>
          : <span className={`save-indicator ${storage.status === 'saved' ? 'ok' : 'mute'}`} role="status">
            {{ idle: 'บันทึกอัตโนมัติเมื่อเริ่มแก้ไข', pending: 'รอบันทึก…', saving: 'กำลังบันทึก…', saved: 'บันทึกแล้ว', disabled: 'สิทธิ์ดูโปรเจกต์' }[storage.status]}
            {storage.status === 'saved' && storage.updatedAt && <time dateTime={storage.updatedAt}> · {new Date(storage.updatedAt).toLocaleTimeString('th-TH')}</time>}
          </span>}
        {roofWarning && <button className="tb warn" onClick={() => openForm('roof')}>ตรวจขอบเขตโหลดหลังคา</button>}
        {result && display === 'beam-deflection' && <span>แอ่นตัวแนวดิ่งเทียบเส้นเชื่อมปลายคาน · mm</span>}
        {result && displacement && display === 'none' && <span>U{displacement} · ระยะในภาพขยาย · ตัวเลข mm</span>}
        {analysisPending && <span>กำลังวิเคราะห์โมเดล…</span>}
        {seismicSlabWarning && <button className="tb warn" disabled={!a || !result} onClick={() => openForm('analysis')}>ตรวจมวลแผ่นดินไหวหลังแก้พื้น</button>}
        {hover && <span>X <span className="num">{fmt(hover[0], 2)}</span> · Y <span className="num">{fmt(hover[1], 2)}</span> · Z <span className="num">{fmt(hover[2], 2)}</span></span>}
        {mode === 'slab' && (
          <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <select className="tb-select" style={{ height: 22, minWidth: 0 }} aria-label="ชนิดพื้น" value={slabDraw.type} onChange={(e) => setSlabDraw({ ...slabDraw, type: e.target.value as SlabDraw['type'] })}>
              <option value="two-way">สองทาง</option><option value="one-way-x">ทางเดียว ช่วง X</option><option value="one-way-y">ทางเดียว ช่วง Y</option><option value="post-tensioned">โพสเทนชัน (PT)</option>
            </select>
            t<input className="tb-select" style={{ width: 48, height: 22, minWidth: 0 }} aria-label="ความหนาพื้น (m)" defaultValue={slabDraw.t} onChange={(e) => { const v = parseFloat(e.target.value); if (v > 0.04 && v < 1) setSlabDraw({ ...slabDraw, t: v }); }} />m
            SDL<input className="tb-select" style={{ width: 44, height: 22, minWidth: 0 }} aria-label="SDL (kN/m²)" defaultValue={slabDraw.sdl} onChange={(e) => { const v = parseFloat(e.target.value); if (v >= 0) setSlabDraw({ ...slabDraw, sdl: v }); }} />
            LL<input className="tb-select" style={{ width: 44, height: 22, minWidth: 0 }} aria-label="LL (kN/m²)" defaultValue={slabDraw.ll} onChange={(e) => { const v = parseFloat(e.target.value); if (v >= 0) setSlabDraw({ ...slabDraw, ll: v }); }} />kN/m²
          </span>
        )}
        {(mode === 'beam' || mode === 'column') && (
          <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>ขนาด{mode === 'beam' ? 'คาน' : 'เสา'}
            <input className="tb-select" style={{ width: 54, height: 22 }} aria-label="กว้าง (m)" value={drawSize[mode][0]} onChange={(e) => { const v = parseFloat(e.target.value); if (v > 0) setDrawSize({ ...drawSize, [mode]: [v, drawSize[mode][1]] }); }} />×
            <input className="tb-select" style={{ width: 54, height: 22 }} aria-label="ลึก (m)" value={drawSize[mode][1]} onChange={(e) => { const v = parseFloat(e.target.value); if (v > 0) setDrawSize({ ...drawSize, [mode]: [drawSize[mode][0], v] }); }} /> m
          </span>
        )}
        <span>GLOBAL</span>
        <select className="tb-select" style={{ height: 22 }} aria-label="หน่วย" value={units} onChange={(e) => setUnits(e.target.value as UnitSys)}>
          {(Object.keys(UNIT_SYS) as UnitSys[]).map((u) => <option key={u} value={u}>{UNIT_SYS[u].label}</option>)}
        </select>
      </div>

      <input ref={fileRef} type="file" hidden accept=".s2k,.$2k,.b2k,.$br,.e2k,.$et,.mgt,.mct,.ifc,.dxf,.csv,.txt,.skp,.dwg" onChange={(e) => { const f = e.target.files?.[0]; if (f) doImport(f); e.target.value = ''; }} />

      {forms.includes('replicate') && <FloatWin title="ทำซ้ำสมาชิกไปอีกชั้น" onClose={() => closeForm('replicate')} x={80} y={110} width={460}>
        <StoryCopy model={full} level={pz} selected={selected} onApply={(op) => { if (addOp(op) && op.op === 'replicateStory') { setPlanZ(op.to); closeForm('replicate'); } }} />
      </FloatWin>}
      {forms.includes('beamGroups') && ds && <FloatWin title="เสนอกลุ่มคานจากผลออกแบบ" onClose={() => closeForm('beamGroups')} x={80} y={110} width={680}>
        <BeamGroups model={model} beams={beamGroups} onSelect={(ids) => { setSelected(ids); setSelNodes([]); }} onApply={(name, members) => {
          addOp({ op: 'designGroup', name, members }); closeForm('beamGroups');
        }} />
      </FloatWin>}
      {forms.includes('tables') && <FloatWin title="ตารางโมเดลและผลวิเคราะห์" onClose={() => closeForm('tables')} x={60} y={106} width={760}>
        <ModelTables model={full} analysisModel={model} result={result} source={resultSource} units={units} selected={selected}
          onPick={focusMember} onSelect={(ids) => { setSelNodes([]); setSelected(ids); }} onRename={(id, name) => addOp({ op: 'memberName', member: id, name })}
          onSection={() => setDialog('section')} onLoads={() => showMemberLoads('frame', '__selection')} onClose={() => closeForm('tables')}
          onStory={(z) => { setPlanZ(z); openPlan(); }}
          onExport={(tab, ids, key) => {
            const set = new Set(ids);
            const U = UNIT_SYS[units];
            const cell = (value: string | number) => typeof value === 'number' ? String(value) : '"' + (/^[=+@\-\t\r]/.test(value) ? "'" : '') + value.replace(/"/g, '""') + '"';
            const header = ['id', 'label', 'story', 'section', ...(tab === 'model' ? ['length (m)'] : ['source', 'case or combination', `min ${key} (${unitOf(units, key)})`, `max ${key} (${unitOf(units, key)})`])];
            const rows = memberReviewRows(full).filter(({ member }) => set.has(member.id)).map(({ member, story, section, length }) => {
              const fields = [member.id, member.name ?? member.id, story?.name ?? '', section];
              if (tab === 'model' || !result) return [...fields, length ?? ''];
              const ex = memberExtreme(memberStations(model, result, member.id, 21, false), key);
              return [...fields, resultSource, result.id, ex.min * U.f, ex.max * U.f];
            });
            download(`${fname} ${tab}.csv`, '\uFEFF' + [header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n'), 'text/csv');
          }} />
      </FloatWin>}
      {forms.includes('runCases') && <FloatWin title="เลือก Load Cases ที่จะรัน" onClose={() => closeForm('runCases')} x={125} y={126} width={450}
        footer={<button className="btn btn-primary" onClick={() => closeForm('runCases')}>ใช้รายการนี้</button>}>
        <RunCases model={model} selected={runCases} onChange={setRunCases} />
      </FloatWin>}
      {forms.includes('snap') && <FloatWin title="ตั้งค่า Snap ในแปลน" onClose={() => closeForm('snap')} x={125} y={126} width={370}>
        {([['joints', 'จุดต่อ / ปลายสมาชิก'], ['midpoints', 'กึ่งกลางคาน'], ['grid', 'จุดตัดกริด']] as const).map(([key, label]) => <label key={key}><input type="checkbox" checked={snap[key]} onChange={(e) => setSnap({ ...snap, [key]: e.target.checked })} /> {label}</label>)}
      </FloatWin>}
      {forms.includes('diaphragm') && <FloatWin title="กำหนด Diaphragm แบบแข็ง" onClose={() => closeForm('diaphragm')} x={125} y={126} width={410}
        footer={<>
          <button className="btn" disabled={!storyJoints.length} onClick={() => addOp({ op: 'diaphragm', id: '', nodes: storyJoints, on: false })}>เอาออกจากกลุ่ม</button>
          <button className="btn btn-primary" disabled={storyJoints.length < 2 || !diaphragmName.trim()} onClick={() => { if (addOp({ op: 'diaphragm', id: diaphragmName, nodes: storyJoints, on: true })) closeForm('diaphragm'); }}>กำหนดกลุ่ม</button>
        </>}>
        <label className="field">ชื่อ Diaphragm <input className="input" value={diaphragmName} onChange={(e) => setDiaphragmName(e.target.value)} /></label>
        <p>ปลายสมาชิกที่เลือกในชั้น {storyName} หรือจุดต่อที่เลือกโดยตรง · {storyJoints.length} จุด</p>
        <p className="dim">ใช้กับโครง 3D เพื่อผูกการเคลื่อนที่ในระนาบชั้น เปิดดูตำแหน่งที่ ตั้งค่ามุมมอง › จุดต่อใน Diaphragm</p>
      </FloatWin>}
      {forms.includes('grid') && <GridStoryForm model={full} manual={manual} onApply={(p) => {
        setParams((x) => ({ ...x, ...p })); setSelected([]); setSelNodes([]); setDrawStart(null); setPlanZ(null); setRunLevel(null);
        openPlan(); setToast('ปรับกริดและชั้นแล้ว');
      }} onClose={() => closeForm('grid')} />}
      {forms.includes('sections') && <SectionsForm model={full} onSelect={setSelected} onResize={(ids, b, h) => addOp({ op: 'section', members: ids, b, h })} onClose={() => closeForm('sections')} />}
      {forms.includes('model') && <FloatWin title="โมเดล · ประวัติการแก้ไข" onClose={() => closeForm('model')} x={70} y={120} width={400}>
        {imported ? <p className="mute" style={{ margin: 0 }}>โมเดลนำเข้าจากไฟล์ · {full.nodes.length} node · {full.members.length} ชิ้นส่วน · สร้างใหม่จากวิซาร์ดได้ที่ File</p>
          : <ModelPanel params={params} set={set} model={full} ops={ops} removeOp={(i) => setOps(ops.filter((_, k) => k !== i))} focusZ={null} setFocusZ={(z) => z != null && setPlanZ(z)} openWizard={() => setWizard(true)} />}
        {imported && ops.map((o, i) => <div key={i} className="dim" style={{ fontSize: 13 }}>{i + 1}. {o.op}</div>)}
      </FloatWin>}
      {forms.includes('materials') && <FloatWin title="วัสดุ · มาตรฐาน · น้ำหนัก" onClose={() => closeForm('materials')} x={120} y={120} width={400}>
        <MaterialsPanel params={params} set={set} model={full} />
        <button className="btn" onClick={() => { closeForm('materials'); openForm('designCode'); }}>มาตรฐานออกแบบ · {CONCRETE_DESIGN_CODES[designCode]}</button>
      </FloatWin>}
      {forms.includes('memberLoads') && <FloatWin title="โหลดรายคานและพื้น" onClose={() => closeForm('memberLoads')} x={70} y={108} width={460}>
        <MemberLoads model={full} selected={selected} level={pz} target={loadTarget} mode={appliedMode} caseId={appliedCaseId} show={showAppliedLoads}
          onTarget={setLoadTarget} onMode={(kind) => showMemberLoads(kind)} onCase={setAppliedCase} onShow={setShowAppliedLoads} onApply={addOp} />
      </FloatWin>}
      {forms.includes('foundations') && <FloatWin title="ฐานรากและกลุ่มเสาเข็ม" onClose={() => closeForm('foundations')} x={60} y={109} width={530}>
        <ModelFoundations model={full} preferredNode={selNodes[0]} result={runDim === '3D' ? result : null}
          onApply={(node, value) => addOp({ op: 'foundation', node, value })} />
      </FloatWin>}
      {forms.includes('modelCheck') && <FloatWin title="Check Model" onClose={() => closeForm('modelCheck')} x={100} y={108} width={480}
        footer={<><button className="btn" onClick={inspectModel}>ตรวจอีกครั้ง</button><button className="btn btn-primary" disabled={!check || !!check.errors.length || analysisPending} onClick={runAnalysis}>เริ่มวิเคราะห์</button></>}>
        <SelectField<LinearSolver> label="ตัวแก้สมการ" value={linearSolver} onChange={setLinearSolver} disabled={analysisPending}
          options={[{ v: 'skyline', l: 'Skyline (ค่าตั้งต้น)' }, { v: 'sparse', l: 'Sparse LDLᵀ' }]} />
        {!xy && <SelectField<number> label="จำนวนโหมด (Modal)" value={modalCount} onChange={setModalCount} disabled={analysisPending}
          options={[{ v: 0, l: 'วิเคราะห์สถิต' }, { v: 3, l: 'สถิต + 3 โหมด' }, { v: 6, l: 'สถิต + 6 โหมด' }, { v: 12, l: 'สถิต + 12 โหมด' }, { v: 24, l: 'สถิต + 24 โหมด' }]} />}
        {!xy && modalCount > 0 && <button className="btn" onClick={() => openForm('massSource')}>ดู Mass Source</button>}
        {!xy && modalCount > 0 && <label className="field"><span>
          <input type="checkbox" checked={accidentalTorsion} onChange={(event) => setAccidentalTorsion(event.target.checked)} disabled={analysisPending} />
          {' '}แรงบิดโดยบังเอิญ ±5% (Rigid Diaphragm)
        </span></label>}
        {!!secondOrderChoices.length && <SelectField label="วิเคราะห์อันดับสอง P-Δ/P-δ" value={secondOrderChoice?.v ?? ''} onChange={setSecondOrderKey} disabled={analysisPending}
          options={[{ v: '', l: 'อันดับหนึ่งทุกกรณี' }, ...secondOrderChoices]} />}
        {secondOrderChoice && <p className="dim">ผลอันดับสองใช้เฉพาะ {secondOrderChoice.l} โปรแกรมคำนวณชุดรวมที่เลือกพร้อมกันและแสดงการลู่เข้าใน Run Log</p>}
        <button className="btn" disabled={analysisPending} onClick={() => openForm('runCases')}>Load Cases ที่จะรัน ({runModel.cases.length}/{model.cases.length})</button>
        <p>{xy ? 'พื้น XY' : 'โครง 3D'} · {model.nodes.length} จุดต่อ · {model.members.length} ชิ้นส่วน · {model.supports.length} จุดรองรับ</p>
        {!check ? <p className="warn">โมเดลหรือระนาบวิเคราะห์เปลี่ยนแล้ว กดตรวจอีกครั้ง</p>
          : check.errors.length ? <><strong className="err">พบ {check.errors.length} รายการที่ต้องแก้ก่อนรัน</strong><ul>{check.errors.map((error) => <li key={error.message}>{error.message} {(error.member || error.node || error.slab) && <button className="chip" onClick={() => focusIssue(error)}>ไปที่ตำแหน่ง</button>}</li>)}</ul></>
          : <p>ผ่านการตรวจเบื้องต้น · โปรแกรมจะตรวจเสถียรภาพของเมทริกซ์ความแข็งระหว่าง Run</p>}
        {warnings.length > 0 && <ul>{warnings.map((warning, index) => <li className="warn" key={index}>{warning}</li>)}</ul>}
      </FloatWin>}
      {forms.includes('runLog') && <FloatWin title="Run Log · บันทึกการวิเคราะห์" onClose={() => closeForm('runLog')} x={110} y={130} width={560}
        footer={<>{analysisPending && <button className="btn" onClick={stopAnalysis}>ยกเลิกรอบนี้</button>}{a?.modal && <button className="btn btn-primary" onClick={showModal}>ดูคาบและรูปโหมด</button>}<button className="btn" onClick={() => closeForm('runLog')}>ปิดบันทึก</button></>}>
        <p role="status" className={analysisError ? 'err' : ''}>{analysisPending ? 'กำลังวิเคราะห์' : analysisError ? 'วิเคราะห์ไม่ได้' : a ? 'วิเคราะห์เสร็จ' : 'บันทึกจากรอบล่าสุด'}</p>
        {a?.secondOrder && <p className="num">{a.secondOrder.id} · P-Δ/P-δ ลู่เข้าที่รอบ {a.secondOrder.iterations}</p>}
        {reply?.ok === false && reply.location && <button className="btn" onClick={() => focusAnalysisLocation(reply.location!)}>ซูมไปตำแหน่งที่ตรวจพบ</button>}
        <ol className="run-log" role="log" aria-label="ขั้นตอนจากตัวคำนวณ">
          {runLog.map((entry, index) => <li key={index}><span>{fmt(entry.elapsed / 1000, 2)} s</span>{entry.message}</li>)}
        </ol>
      </FloatWin>}
      {forms.includes('modal') && a?.modal && <FloatWin title="คาบและรูปโหมด (Modal)" onClose={() => { closeForm('modal'); setModalPlaying(false); }} x={72} y={132} width={475}>
        <div className="seg" aria-label="การแสดงรูปโหมด" role="group">
          <button onClick={open3d}>เปิด 3D</button>
          <button aria-pressed={modalPlaying} onClick={() => { open3d(); setModalPlaying(!modalPlaying); }}>{modalPlaying ? 'หยุดภาพเคลื่อนไหว' : 'เล่นภาพเคลื่อนไหว'}</button>
        </div>
        <button className="btn" onClick={showSpectrum}>Response Spectrum · มยผ.</button>
        <p className="dim">เส้นสีแดงแสดงรูปโหมดแบบขยาย ความเร็วภาพตั้งไว้สำหรับดูรูปทรง คาบจริงอยู่ในตาราง</p>
        <table className="table"><thead><tr><th>โหมด</th><th>คาบ (s)</th><th>Hz</th><th>X (%)</th><th>Y (%)</th><th>Z (%)</th></tr></thead>
          <tbody>{a.modal.modes.map((mode, index) => <tr key={index}>
            <td><button className="chip" aria-pressed={modeIndex === index} onClick={() => { open3d(); setModeIndex(index); }}>{index + 1}</button></td>
            <td className="num">{fmt(mode.period, 4)}</td><td className="num">{fmt(mode.frequency, 3)}</td>
            {mode.massRatio.map((ratio, q) => <td key={q} className="num">{fmt(ratio * 100, 2)}</td>)}
          </tr>)}</tbody>
          <tfoot><tr><th colSpan={3}>มวลมีส่วนร่วมสะสม</th>{[0, 1, 2].map((q) => <td key={q} className="num">{fmt(a.modal!.modes.reduce((sum, mode) => sum + mode.massRatio[q], 0) * 100, 2)}</td>)}</tr></tfoot>
        </table>
      </FloatWin>}
      {forms.includes('spectrum') && <FloatWin title="Response Spectrum · มยผ. 1301/1302-61" centered onClose={() => closeForm('spectrum')} width={700}
        footer={<><button className="btn" onClick={configureSpectrum}>ตั้งค่าสเปกตรัม</button>
          {a && <button className="btn" onClick={() => { closeForm('spectrum'); openForm('dptChecks'); }}>ตรวจ Drift และเสถียรภาพ</button>}</>}>
        {a?.modal ? <ResponseSpectrumPanel model={model} modal={a.modal} eccentricModal={a.eccentricModal} seismic={params.seismic} units={units} /> : <>
          <p>เลือกจำนวนโหมดใน Check Model แล้วรันวิเคราะห์โครง 3D เพื่อใช้คาบและรูปโหมดของโมเดลปัจจุบัน</p>
          <button className="btn btn-primary" onClick={() => { closeForm('spectrum'); inspectModel(); }}>เปิด Check Model</button>
        </>}
      </FloatWin>}
      {forms.includes('dptChecks') && a && <FloatWin title="ตรวจ Drift และเสถียรภาพ · มยผ." centered width={760}
        onClose={() => closeForm('dptChecks')} footer={<>
          <button className="btn" onClick={() => { closeForm('dptChecks'); configureSpectrum(); }}>ตั้งค่าแผ่นดินไหว</button>
          <button className="btn" onClick={() => { closeForm('dptChecks'); openForm('massSource'); }}>Mass Source</button>
        </>}>
        <DptChecks model={model} analysis={a} seismic={params.seismic} units={units} />
      </FloatWin>}
      {forms.includes('spectrumSettings') && <FloatWin title="ตั้งค่าสเปกตรัมแผ่นดินไหว" centered onClose={() => closeForm('spectrumSettings')} width={495}
        footer={<button className="btn btn-primary" onClick={() => { closeForm('spectrumSettings'); showSpectrum(); }}>กลับไป Response Spectrum</button>}>
        <SeismicFields p={params} set={set} spectrumOnly />
      </FloatWin>}
      {forms.includes('designCode') && <FloatWin title="ตั้งค่ามาตรฐานออกแบบ" onClose={() => closeForm('designCode')} width={410} x={130} y={120}
        footer={<button className="btn btn-primary" disabled={!a || hasShell} onClick={startDesign}>รันออกแบบ</button>}>
        <SelectField<ConcreteDesignCode> label="มาตรฐานออกแบบคอนกรีต" value={designCode} onChange={(code) => {
          setDesignCode(code); setDesignOn(false); setReport(false);
        }} options={[{ v: 'eit', l: CONCRETE_DESIGN_CODES.eit }, { v: 'aci', l: CONCRETE_DESIGN_CODES.aci }]} />
        {hasShell && <p>รุ่นนี้แสดงผลวิเคราะห์ Shell การตรวจหน้าตัดและเหล็กเสริมอยู่ในเฟส 3</p>}
        {a && !hasShell && !designReady && <p className="warn">เลือกกรณีโหลดของชุดออกแบบให้ครบใน Analyze › เลือก Load Cases ที่จะรัน</p>}
        <p className="dim">{CONCRETE_DESIGN_SCOPE[designCode]} · ใช้ชุดรวมน้ำหนักของโมเดล</p>
      </FloatWin>}
      {forms.includes('massSource') && <FloatWin title="Mass Source" onClose={() => closeForm('massSource')} x={100} y={108} width={510}>
        <MassSourceForm model={full} onApply={(factors) => addOp({ op: 'massSource', factors })} />
      </FloatWin>}
      {forms.includes('ptLayout') && (full.meta?.slabs ?? []).filter((panel) => panel.id === ptTarget && panel.type === 'post-tensioned').map((panel) =>
        <FloatWin key={panel.id} title={`ผังพื้น PT · ${panel.id}`} onClose={() => closeForm('ptLayout')} x={90} y={108} width={480}>
          <PtLayoutForm model={full} panel={panel} onApply={(layout) => { addOp({ op: 'ptLayout', slab: panel.id, layout }); closeForm('ptLayout'); }} />
        </FloatWin>
      )}
      {forms.includes('roof') && <FloatWin title="โครงหลังคาจั่ว" onClose={() => closeForm('roof')} x={130} y={108} width={470}>
        <NumField label="ยกสันหลังคาจากชั้นบนสุด (0 = เอาออก)" unit="m" value={params.gableRise ?? 0} min={0} max={20} onChange={(value) => set('gableRise', value)} />
        <p className="warn" style={{ margin: 0 }}>จันทันต่อกับแนวเสาริมทั้งสองด้าน สันวิ่งแนว X และใช้หน้าตัดคานของอาคาร โปรแกรมยังไม่สร้างโหลดมุง แรงลมบนหลังคา หรือมวลแผ่นดินไหวหลังคาให้</p>
      </FloatWin>}
      {forms.includes('lateral') && <FloatWin title={full.meta?.cfdWind?.[lateralCase] ? 'แรงลม CFD · แรงที่จุดต่อ' : 'แรงลมและแผ่นดินไหว · วิธีสถิต'} onClose={() => closeForm('lateral')} x={36} y={108} width={560}>
        <LateralResults model={full} caseId={lateralCase} onCase={setLateralCase} />
        {seismicSlabWarning && <p className="warn">ตรวจมวลแผ่นดินไหวหลังเพิ่มหรือลบพื้น</p>}
        {roofWarning && <p className="warn">สูตรและแรงด้านข้างนี้ยังไม่รวมน้ำหนักและแรงลมของโครงหลังคาจั่ว</p>}
      </FloatWin>}
      {forms.includes('windCfd') && <FloatWin title="แรงลม CFD 3 มิติ" onClose={() => closeForm('windCfd')} x={45} y={118} width={620}>
        <Suspense fallback={<p role="status">กำลังเปิดเครื่องมือ CFD</p>}><WindCfd model={full}
          onApply={(value) => addOp({ op: 'cfdWind', direction: value.input.direction, value })}
          onRemove={(direction) => addOp({ op: 'cfdWind', direction, value: null })}
          onShow={(caseId) => {
            chooseView('none'); closeForm('windCfd'); setLateralCase(caseId); selectResult('case', caseId); setOverlayPane(active); openForm('lateral');
          }}
          onCombos={() => { closeForm('windCfd'); openForm('loadDefinitions'); }} /></Suspense>
      </FloatWin>}
      {forms.includes('loadDefinitions') && <FloatWin title="Define Loads" onClose={() => closeForm('loadDefinitions')} x={130} y={108} width={420}>
        <LoadDefinitions model={full} onApply={addOp} />
      </FloatWin>}
      {forms.includes('seismicRegulation') && <FloatWin title="คัดกรองกฎกระทรวงแผ่นดินไหว พ.ศ. 2564" onClose={() => closeForm('seismicRegulation')} x={95} y={112} width={525}>
        <SeismicRegulation input={params.seismicRegulation}
          modelHeight={!imported ? params.storyHeights.reduce((sum, height) => sum + height, params.gableRise ?? 0) : undefined}
          modelStories={!imported ? params.storyHeights.length : undefined} onChange={(input) => set('seismicRegulation', input)} />
      </FloatWin>}
      {forms.includes('memberName') && nameTarget && <FloatWin title="ตั้งชื่อชิ้นส่วน" onClose={() => closeForm('memberName')} x={130} y={108} width={360}>
        <label className="field">ชื่อสำหรับ {nameTarget} <input className="input" value={memberName} onChange={(e) => setMemberName(e.target.value)} /></label>
        <button className="btn btn-primary" onClick={() => { addOp({ op: 'memberName', member: nameTarget, name: memberName }); closeForm('memberName'); }}>ใช้ชื่อ</button>
      </FloatWin>}
      {forms.includes('reactions') && result && <FloatWin title={`Joint Reactions · ${rid}`} onClose={() => closeForm('reactions')} x={150} y={108} width={350}>
        <label className="field">แกน Global <select className="input" value={reactionView.component} onChange={(e) => setReactionView({ ...reactionView, component: Number(e.target.value) })}>
          {REACTION_COMPONENTS.map((component, index) => <option key={component} value={index}>{component}</option>)}
        </select></label>
        <Seg label="รูปแบบ" value={reactionView.mode} options={[{ v: 'color', l: 'สีและตัวเลข' }, { v: 'bars', l: 'กราฟแท่งและตัวเลข' }]} onChange={(mode) => setReactionView({ ...reactionView, mode })} />
        <p className="dim" style={{ margin: 0 }}>ส้มเป็นค่าบวก น้ำเงินเป็นค่าลบ · ดูแรงที่ฐานได้โดยเลือกชั้นฐานในแปลน</p>
      </FloatWin>}
      {forms.includes('loads') && <FloatWin title="น้ำหนักบรรทุก · ลม · แผ่นดินไหว" onClose={() => closeForm('loads')} x={140} y={110} width={400}>
        <button className="btn" onClick={openWindCfd}>แรงลม CFD 3 มิติ</button>
        {manual || imported ? <>
          <button className="btn" onClick={() => { closeForm('loads'); showMemberLoads(appliedMode, loadTarget); }}>กำหนดโหลดรายคานและพื้น</button>
          <button className="btn" onClick={() => { closeForm('loads'); openForm('loadDefinitions'); }}>กำหนด Load Case / Load Combination</button>
          <button className="btn" onClick={() => { closeForm('loads'); configureSpectrum(); }}>ตั้งค่าสเปกตรัมแผ่นดินไหว</button>
          {manual && <SelectField label="ชุดรวมน้ำหนักตั้งต้น" value={params.combos ?? 'aci'} onChange={(preset) => set('combos', preset)} options={[
            { v: 'aci', l: 'ACI · 1.2D + 1.6L' }, { v: 'thai2566', l: 'กฎกระทรวง พ.ศ. 2566 · 1.4D + 1.7L' },
          ]} />}
        </> : <LoadsPanel params={params} set={set} model={full} resId={rid} source={resultSource} onResult={selectResult} />}
      </FloatWin>}
      {forms.includes('groups') && <FloatWin title="กลุ่มชิ้นส่วน" onClose={() => closeForm('groups')} x={160} y={120} width={380}><GroupsPanel model={full} selected={selected} onSelect={setSelected} onSaveGroup={() => setDialog('group')} /></FloatWin>}
      {forms.includes('analysis') && a && result && <FloatWin title="ผลวิเคราะห์" onClose={() => closeForm('analysis')} x={180} y={120} width={400}><AnalysisPanel a={a} model={model} result={result} warnings={warnings} runDim={runDim} units={units} /></FloatWin>}
      {forms.includes('plans') && <FloatWin title="แปลนทุกชั้น (XY)" onClose={() => closeForm('plans')} x={90} y={110} width={Math.min(760, window.innerWidth - 120)}>
        <StoryPlans model={full} current={pz} onPick={(z) => { setPlanZ(z); openPlan(); }} />
        <p className="dim" style={{ margin: 0, fontSize: 12.5 }}>คลิกแปลนเพื่อแสดงชั้นนั้นในหน้าต่างแปลน · คานลดระดับเป็นเส้นประสีส้ม · พื้นเป็นพื้นสีฟ้า</p>
      </FloatWin>}
      {forms.includes('checks') && a && <FloatWin title="ตรวจสอบด้วยมือ (Hand check)" onClose={() => closeForm('checks')} x={150} y={110} width={560}>
        <CrossCheckPanel model={model} a={a} result={result} selected={selected} />
      </FloatWin>}
      {forms.includes('ai') && <FloatWin title="ผู้ช่วย AI · Gemini" onClose={() => closeForm('ai')} x={Math.max(60, window.innerWidth - 560)} y={110} width={480}>
        <AiPanel backend={backend} serverAi={serverAi} params={params} model={full} imported={!!imported} onApply={applyAi} />
      </FloatWin>}
      {forms.includes('shellResults') && hasShell && <FloatWin title="ผล Shell" centered width={440} onClose={() => closeForm('shellResults')}>
        <ShellResults model={model} result={result} component={shellComponent} onComponent={setShellComponent} onCut={setShellCut} units={units} />
      </FloatWin>}
      {forms.includes('shellWalls') && <FloatWin title="ผนังและแกน Core (Shell)" centered width={460} onClose={() => closeForm('shellWalls')}>
        <ShellWallsForm model={full} level={pz} onApply={(wall) => {
          if (!addOp({ op: 'shellWall', id: wall.id, wall })) return false;
          open3d();
          return true;
        }} onRemove={(id) => addOp({ op: 'shellWall', id, wall: null })} />
      </FloatWin>}
      {forms.includes('slabs') && <FloatWin title={`พื้น · ชั้น ${storyName}`} onClose={() => closeForm('slabs')} x={110} y={120} width={460}>
        {!imported && !manual && <details>
          <summary>ระบบพื้นของโมเดลตั้งต้นทุกชั้น</summary>
          <SlabFields slab={params.slab} onChange={(slab) => set('slab', slab)} />
        </details>}
        <Seg<SlabDraw['type']> label="ชนิดพื้นที่จะวาด" value={slabDraw.type} onChange={(v) => setSlabDraw({ ...slabDraw, type: v })} options={[{ v: 'two-way', l: 'สองทาง' }, { v: 'one-way-x', l: 'ทางเดียว X' }, { v: 'one-way-y', l: 'ทางเดียว Y' }, { v: 'post-tensioned', l: 'โพสเทนชัน (PT)' }]} />
        {slabDraw.type === 'post-tensioned' && !shellMesh && <p className="dim">{ptScope}</p>}
        <label><input type="checkbox" checked={shellMesh} onChange={(e) => { setShellMesh(e.target.checked); if (e.target.checked && slabDraw.type.startsWith('one-way')) setSlabDraw({ ...slabDraw, type: 'two-way' }); }} /> วาดเป็น Shell MITC4</label>
        <NumField label="ขนาด Shell mesh สูงสุด" unit="m" value={shellSize} min={0.15} max={10} onChange={setShellSize} />
        <NumField label="ความแข็งดิน Winkler (0 = อิสระ)" unit="kN/m³" value={shellWinkler} min={0} max={1e9} onChange={setShellWinkler} />
        <label><input type="checkbox" checked={shellRefine} onChange={(e) => setShellRefine(e.target.checked)} /> เพิ่มความละเอียดรอบหัวเสา</label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 8 }}>
          <NumField label="หนา" unit="m" value={slabDraw.t} min={0.05} max={1} onChange={(v) => setSlabDraw({ ...slabDraw, t: v })} />
          <NumField label="SDL" unit="kN/m²" value={slabDraw.sdl} min={0} max={50} onChange={(v) => setSlabDraw({ ...slabDraw, sdl: v })} />
          <NumField label="LL" unit="kN/m²" value={slabDraw.ll} min={0} max={50} onChange={(v) => setSlabDraw({ ...slabDraw, ll: v })} />
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-primary" onClick={() => setDraw('slab')}><SquareStack size={16} />วาดพื้น (คลิกในช่อง)</button>
          <button className="btn" onClick={slabsOnLevel} disabled={!full.meta?.gridX}>ใส่ทุกช่องของชั้นนี้</button>
        </div>
        <table className="table">
          <thead><tr><th>พื้น</th><th>ชนิด</th><th className="r">ขนาด m</th><th className="r">t</th><th className="r">LL</th><th /></tr></thead>
          <tbody>{(full.meta?.slabs ?? []).filter((sl) => Math.abs(sl.z - pz) < 1e-6).map((sl) => (
            <tr key={sl.id}>
              <td className="num">{sl.id}</td><td>{{ 'two-way': 'สองทาง', 'one-way-x': '1 ทาง X', 'one-way-y': '1 ทาง Y', plank: 'แผ่นสำเร็จ', cantilever: 'ยื่น', 'post-tensioned': 'โพสเทนชัน (PT)' }[sl.type]}</td>
              <td className="r num">{fmt(sl.x1 - sl.x0, 2)}×{fmt(sl.y1 - sl.y0, 2)}</td><td className="r num">{fmt(sl.thickness * 100, 0)} cm</td><td className="r num">{fmt(sl.live, 2)}</td>
              <td className="r">
                {canMeshSlab(sl, shellSize) && <button className="btn" aria-label={`ตั้ง Shell mesh ${sl.id}`} onClick={() => addOp({ op: 'slabMesh', ids: [sl.id], mesh: { size: shellSize, refine: shellRefine, winkler: shellWinkler } })}>{sl.mesh ? 'ปรับ mesh' : 'Shell'}</button>}
                {sl.mesh && <button className="btn" aria-label={`เอา Shell mesh ${sl.id} ออก`} onClick={() => addOp({ op: 'slabMesh', ids: [sl.id], mesh: null })}>ถอด mesh</button>}
                {sl.type === 'post-tensioned' && <button className="btn" onClick={() => { setPtTarget(sl.id); closeForm('slabs'); openForm('ptLayout'); }}>ผัง PT</button>}
                {sl.type !== 'cantilever' && <button className="btn" title="ใช้ชนิด ความหนา และโหลดที่ตั้งไว้ด้านบนกับแผงนี้" onClick={() => addOp({ op: 'slab', replaceId: sl.id, x0: sl.x0, x1: sl.x1, y0: sl.y0, y1: sl.y1, z: sl.z, ...slabDraw })}>ใช้ค่าพื้น</button>}
                <button className="icon-btn" style={{ width: 26, height: 26 }} onClick={() => addOp({ op: 'slabDelete', ids: [sl.id] })} aria-label={`ลบพื้น ${sl.id}`}><Trash2 size={14} /></button></td>
            </tr>
          ))}</tbody>
        </table>
        <p className="dim" style={{ margin: 0, fontSize: 12.5 }}>พื้น Shell รับแรงตามพื้นที่และใช้จุดต่อร่วมกับคานและเสา พื้นวิธีเดิมส่งโหลดไปยังคานขอบ</p>
      </FloatWin>}
      {forms.includes('start') && !wizard && <FloatWin title="เริ่มต้นใช้งาน UCC STRUCT" onClose={() => closeForm('start')} x={Math.max(60, window.innerWidth / 2 - 250)} y={110} width={500}
        footer={<button className="btn btn-primary" onClick={() => closeForm('start')}>ปิดคู่มือ</button>}>
        <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 14 }}>
          <li><strong>ตั้งกริดและชั้น</strong> · กดกริดและชั้นเพื่อกำหนดพิกัดและความสูง เปิดโมเดลตัวอย่างได้ที่ File</li>
          <li><strong>วาดและใส่โหลด</strong> · ลากคานบนแปลน คลิกวางเสาและพื้น แล้วกำหนดจุดรองรับและโหลดรายคานหรือพื้น</li>
          <li><strong>วิเคราะห์</strong> · กด Check Model แล้วเริ่มวิเคราะห์ ดูขั้นตอนใน Run Log และเลือก Load Case หรือ Load Combination ในแถบผล</li>
          <li><strong>ออกแบบ</strong> · เลือกมาตรฐาน แล้วเปิดดูชิ้นส่วนวิกฤตและเหล็กเสริม</li>
          <li><strong>ตรวจและส่งงาน</strong> · Analyze › ตรวจสอบด้วยมือ, File › รายการคำนวณ, File › Export</li>
        </ol>
        <p className="dim" style={{ margin: 0, fontSize: 12.5 }}>หน้าต่างนี้เปิดได้อีกที่ Help › เริ่มต้นใช้งาน</p>
      </FloatWin>}
      {forms.includes('bench') && <FloatWin title="Benchmark" onClose={() => closeForm('bench')} x={200} y={100} width={460}><BenchPanel /></FloatWin>}
      {forms.includes('modules') && <FloatWin title="โมดูลออกแบบ" onClose={() => closeForm('modules')} x={220} y={110} width={420}><ModulesPanel /></FloatWin>}
      {forms.includes('shortcuts') && <FloatWin title="คีย์ลัด" onClose={() => closeForm('shortcuts')} x={240} y={140} width={360}>
        <table className="table"><tbody>{[['Ctrl N', 'โมเดลใหม่'], ['Ctrl S', 'บันทึก'], ['Ctrl Z', 'ย้อนกลับ'], ['Ctrl Y / Ctrl Shift Z', 'ทำซ้ำ'], ['Ctrl A', 'เลือกทั้งหมด'], ['Shift / Ctrl + คลิก', 'เลือกเพิ่ม'], ['Del', 'ลบ'], ['Esc', 'ล้างการเลือก / จบการวาด'], ['ลากเมาส์ซ้าย / ขวา', 'หมุน / เลื่อน'], ['ล้อเมาส์', 'ซูม']].map(([k, v]) => <tr key={k}><td><span className="kbd">{k}</span></td><td>{v}</td></tr>)}</tbody></table>
      </FloatWin>}
      {forms.includes('about') && <FloatWin title="เกี่ยวกับ UCC STRUCT" onClose={() => closeForm('about')} x={260} y={140} width={420}>
        <p style={{ margin: 0 }}>UCC STRUCT รุ่น {APP_VERSION} · วิเคราะห์ frame 3 มิติ และออกแบบ คสล. ในเบราว์เซอร์ คำนวณบนเครื่องของผู้ใช้ เซิร์ฟเวอร์เก็บเฉพาะบัญชีและโปรเจกต์</p>
        <p style={{ margin: 0 }}>พัฒนาโดย {DEVELOPER_NAME}</p>
        <p className="dim" style={{ margin: 0, fontSize: 13 }}>ไฟล์ SAP2000, ETABS, midas และ CSiBridge เขียนตามรูปแบบไฟล์ข้อความที่เผยแพร่ ควรเปิดตรวจในโปรแกรมนั้นทุกครั้ง</p>
      </FloatWin>}

      {importInfo && <FloatWin title={`Import · ${importInfo.name}`} onClose={() => setImportInfo(null)} x={Math.max(60, window.innerWidth / 2 - 240)} y={130} width={480}
        footer={<button className="btn btn-primary" onClick={() => setImportInfo(null)}>ตกลง</button>}>
        <strong>{importInfo.summary}</strong>
        {importInfo.warnings.length > 0 && <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: 'var(--mute)' }}>{importInfo.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
      </FloatWin>}

      {dialog && <OpDialog key={dialog} kind={dialog} selected={supportDialog?.nodes ?? (dialog === 'stair' || dialog === 'drop' ? selBeams.map((m) => m.id) : selected)}
        targetNote={supportDialog?.note} springDefaults={sharedSpring}
        onSprings={dialog === 'support' ? () => setDialog('jointSpring') : undefined}
        defaults={{ b: firstSec?.b ?? params.beam.b, h: firstSec?.h ?? params.beam.h, colB: params.column.b, colH: params.column.h }}
        sections={full.sections} cases={full.cases.map((c) => ({ id: c.id, name: c.name }))} designNames={(full.designGroups ?? []).map((g) => g.name)}
        markPrefix={selMembers.every((m) => m.kind === 'column') ? 'C' : 'B'} onClose={() => setDialog(null)} onApply={addOp} />}
      {confirmNew && <div className="modal-back" onClick={() => setConfirmNew(false)}>
        <section className="modal" role="dialog" aria-label="สร้างโมเดลว่างใหม่" onClick={(event) => event.stopPropagation()} style={{ padding: 20 }}>
          <h2>สร้างโมเดลว่างใหม่</h2><p>ระบบจะบันทึกโมเดลปัจจุบันก่อนเปิดโมเดลว่าง</p>
          <button className="btn" onClick={() => setConfirmNew(false)}>กลับไปที่โมเดลเดิม</button>{' '}
          <button className="btn btn-primary" onClick={async () => { const grid = confirmNew === 'grid'; if (await replaceModel(emptyBuilding) && grid) setForms(['grid']); }}>สร้างโมเดลว่าง</button>
        </section>
      </div>}
      {wizard && <Wizard initial={manual || imported ? defaultBuilding : params} onClose={() => setWizard(false)} onDone={async (p) => {
        if (!await replaceModel(p)) return;
        setToast('สร้างโมเดลแล้ว · ตรวจโมเดลก่อน Run');
      }} />}
      {forms.includes('engineeringChecks') && <EngineeringChecks key={checkSource ? `${checkSource.memberId}/${checkSource.run}` : 'manual'}
        onClose={() => closeForm('engineeringChecks')} source={checkSource} initial="punching" name={model.name} engineer={user.name}
        initialUnits={units === 'tonf' ? 'tf' : units} storageKey={`ucc.engineering.${user.id}.${projectId ?? 'new'}`}
        project={{ draft: engineeringChecks, onChange: canSave ? (next) => setField('engineeringChecks', next) : undefined }} />}
      {buildingReport && a && currentRun && <BuildingReport model={model} params={params} analysis={a} design={ds} designCode={designCode}
        activeResult={result} preferredLevel={pz} run={currentRun.startedAt} engineer={user.name} checks={engineeringChecks}
        units={units === 'tonf' ? 'tf' : units} onClose={() => setBuildingReport(false)} />}
      {report && a && ds && <Report model={model} params={params} a={a} ds={ds} ops={ops} warnings={warnings} engineer={user.name} result={result} level={pz} selected={selected} onClose={() => setReport(false)} />}
      {toast && <div className="toast glass fadein" role="status" style={{ top: 112 }}>{toast}</div>}
    </div>
  );
}
