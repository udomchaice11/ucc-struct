import type { PtProfilePoint } from './types';

export function validPtProfile(points: readonly PtProfilePoint[], thickness: number): boolean {
  return Number.isFinite(thickness) && thickness > 0
    && points.length >= 2
    && points[0].station === 0
    && points[points.length - 1].station === 1
    && points.every((point, index) =>
      Number.isFinite(point.station) && Number.isFinite(point.height)
      && point.height > 0 && point.height < thickness
      && (index === 0 || point.station > points[index - 1].station));
}
