import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { BuildingParams, ConcreteDesignCode, Model, Op } from '@udomstr/solver';
import { api, type Project } from '../api';
import type { EngineeringDraft } from '../components/EngineeringChecks';

export interface ProjectDraft {
  params: BuildingParams;
  ops: Op[];
  imported: Model | null;
  designCode: ConcreteDesignCode;
  engineeringChecks?: EngineeringDraft;
}

const SAVE_DELAY = 650;

export function projectSaveTarget(initial: ProjectDraft, id?: string, updatedAt?: string) {
  return {
    id,
    updatedAt,
    requestId: [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''),
    latest: initial,
    saved: initial,
    createDraft: null as ProjectDraft | null,
    task: null as Promise<boolean> | null,
    error: '',
  };
}
type SaveTarget = ReturnType<typeof projectSaveTarget>;

export function useProjectAutosave(target: SaveTarget, draft: ProjectDraft, enabled: boolean) {
  const [, refresh] = useState(0);
  const activeTarget = useRef<SaveTarget | null>(null);
  const timer = useRef<number>();
  const sync = (item: SaveTarget, force = false): Promise<boolean> => {
    if (!enabled) return Promise.resolve(true);
    if (item.task) return item.task;
    if (item.saved === item.latest && (!force || item.id)) return Promise.resolve(true);

    const notify = () => { if (activeTarget.current === item) refresh((v) => v + 1); };
    item.error = '';
    item.task = (async () => {
      do {
        const creating = !item.id;
        const snapshot = creating ? (item.createDraft ??= item.latest) : item.latest;
        const p = await api.saveProject({
          id: item.id, requestId: creating ? item.requestId : undefined,
          name: snapshot.imported?.name ?? snapshot.params.name, mode: 'building',
          params: { ...snapshot.params, designCode: snapshot.designCode, engineeringChecks: snapshot.engineeringChecks } satisfies Project['params'],
          ops: snapshot.ops, model: snapshot.imported ?? undefined,
        });
        item.id = p.id;
        item.updatedAt = p.updatedAt;
        item.saved = snapshot;
        item.createDraft = null;
        if (creating && activeTarget.current === item && location.hash === '#building') {
          history.replaceState(history.state, '', `#building/${p.id}`);
        }
      } while (item.saved !== item.latest);
      return true;
    })().catch((error: unknown) => {
      item.error = error instanceof Error
        ? error.name === 'TimeoutError' ? 'หมดเวลาติดต่อเซิร์ฟเวอร์' : error.message
        : String(error);
      return false;
    }).finally(() => { item.task = null; notify(); });
    notify();
    return item.task;
  };
  const syncRef = useRef(sync);

  useLayoutEffect(() => {
    syncRef.current = sync;
    activeTarget.current = target;
    target.latest = draft;
  });

  useEffect(() => {
    if (!enabled || target.saved === draft) return;
    timer.current = window.setTimeout(() => { void syncRef.current(target); }, SAVE_DELAY);
    return () => window.clearTimeout(timer.current);
  }, [draft, enabled, target]);

  useEffect(() => {
    if (!enabled) return;
    const flush = () => { void syncRef.current(target); };
    const hidden = () => { if (document.visibilityState === 'hidden') flush(); };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (target.saved === target.latest && !target.task) return;
      event.preventDefault();
      event.returnValue = '';
    };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('online', flush);
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('online', flush);
      window.removeEventListener('beforeunload', beforeUnload);
      if (activeTarget.current === target) activeTarget.current = null;
      if (target.saved !== target.latest && !target.error) flush();
    };
  }, [enabled, target]);

  return {
    id: target.id,
    status: !enabled ? 'disabled' : target.task ? 'saving' : target.error ? 'error' : target.saved !== draft ? 'pending' : target.id ? 'saved' : 'idle',
    error: target.error,
    updatedAt: target.updatedAt,
    save: (force = false) => {
      window.clearTimeout(timer.current);
      return syncRef.current(target, force);
    },
  } as const;
}
