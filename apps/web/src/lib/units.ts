export type UnitSys = 'kN' | 'kgf' | 'tonf';
export const UNIT_SYS: Record<UnitSys, { label: string; f: number; F: string; M: string; d: number }> = {
  kN: { label: 'kN, m, C', f: 1, F: 'kN', M: 'kN·m', d: 2 },
  kgf: { label: 'Kgf, m, C', f: 101.9716213, F: 'kgf', M: 'kgf·m', d: 0 },
  tonf: { label: 'Tonf, m, C', f: 0.1019716213, F: 'tonf', M: 'tonf·m', d: 3 },
};
/** Unit label for a result key in a unit system */
export const unitOf = (u: UnitSys, key: string) => (['M2', 'M3', 'T'].includes(key) ? UNIT_SYS[u].M : ['N', 'V2', 'V3'].includes(key) ? UNIT_SYS[u].F : '');
