/**
 * Selected nominal H sections from the SYS Thai Standards catalogue,
 * effective August 2026, PDF p. 6, TIS 1227-2558. SI: mm, mm², mm⁴.
 */
export const TIS_H_SOURCE = 'https://www.syssteel.com/wp-content/uploads/2026/10/SYS-Catalog-Thai-Effective-August2026.pdf';
export const TIS_H_PROFILES = [
  { id: '100x100-17.2', depth: 100, flange: 100, tw: 6, tf: 8, fillet: 10, kgPerM: 17.2, area: 2190, ix: 383e4, iy: 134e4 },
  { id: '150x150-31.5', depth: 150, flange: 150, tw: 7, tf: 10, fillet: 11, kgPerM: 31.5, area: 4014, ix: 1640e4, iy: 563e4 },
  { id: '200x200-49.9', depth: 200, flange: 200, tw: 8, tf: 12, fillet: 13, kgPerM: 49.9, area: 6353, ix: 4720e4, iy: 1600e4 },
  { id: '250x250-72.4', depth: 250, flange: 250, tw: 9, tf: 14, fillet: 16, kgPerM: 72.4, area: 9218, ix: 10800e4, iy: 3650e4 },
  { id: '300x150-36.7', depth: 300, flange: 150, tw: 6.5, tf: 9, fillet: 13, kgPerM: 36.7, area: 4678, ix: 7210e4, iy: 508e4 },
  { id: '300x300-94.0', depth: 300, flange: 300, tw: 10, tf: 15, fillet: 18, kgPerM: 94, area: 11980, ix: 20400e4, iy: 6750e4 },
] as const;

export function tisHGeometry(id: string) {
  const shape = TIS_H_PROFILES.find((s) => s.id === id);
  if (!shape) return undefined;
  const { depth, flange, tw, tf, fillet, area, ix, iy } = shape;
  return { depth, flange, tw, tf, area, ix, iy, clearWeb: depth - 2 * (tf + fillet),
    // The catalogue lists elastic moduli S. Use them as lower bounds on the plastic moduli.
    zx: 2 * ix / depth, zy: 2 * iy / flange };
}
