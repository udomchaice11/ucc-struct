import type { BuildingParams } from '@udomstr/solver';

export const MAX_NODES = 6000;

export function gridNodeCount(params: Pick<BuildingParams, 'xSpans' | 'ySpans' | 'storyHeights'>) {
  return (params.xSpans.length + 1) * (params.ySpans.length + 1) * (params.storyHeights.length + 1);
}
