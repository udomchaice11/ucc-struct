import type { SlabPanel } from '@udomstr/solver';

export function slabLoadForCase(panel: SlabPanel, caseId: string) {
  const cases = panel.cases ?? { dead: 'DL', sdl: 'SDL', live: 'LL' };
  const sdl = panel.sdl ?? 0;
  return (caseId === cases.dead ? panel.dead - sdl : 0)
    + (caseId === cases.sdl ? sdl : 0)
    + (caseId === cases.live ? panel.live : 0)
    + (panel.extraLoads?.[caseId] ?? 0);
}
