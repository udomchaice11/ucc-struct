const nf = new Map<number, Intl.NumberFormat>();

export function fmt(v: number, d = 2): string {
  if (!Number.isFinite(v)) return '–';
  let f = nf.get(d);
  if (!f) {
    f = new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    nf.set(d, f);
  }
  const s = f.format(Math.abs(v) < 0.5 * 10 ** -d ? 0 : v);
  return s.replace('-', '−');
}

export function parseList(text: string): number[] | null {
  const parts = text.split(/[,\s]+/).filter(Boolean);
  const out: number[] = [];
  for (const p of parts) {
    const m = p.match(/^(\d+(?:\.\d+)?)(?:[x×*](\d+))?$/);
    if (!m) return null;
    const v = parseFloat(m[1]);
    const n = m[2] ? parseInt(m[2], 10) : 1;
    if (!Number.isFinite(v) || !(v > 0) || n < 1 || n > 6000 || out.length + n > 6000) return null;
    for (let i = 0; i < n; i++) out.push(v);
  }
  return out.length ? out : null;
}

export function listText(xs: number[]): string {
  if (xs.length > 1 && xs.every((x) => x === xs[0])) return `${xs[0]}×${xs.length}`;
  return xs.join(', ');
}

export const UNIT: Record<string, string> = { N: 'kN', V2: 'kN', V3: 'kN', T: 'kN·m', M2: 'kN·m', M3: 'kN·m', stress: 'MPa', defl: 'mm', design: '' };
export const FORCE_LABEL: Record<string, string> = {
  N: 'แรงตามแกน N',
  V2: 'แรงเฉือน V2',
  V3: 'แรงเฉือน V3',
  T: 'แรงบิด T',
  M2: 'โมเมนต์ M2',
  M3: 'โมเมนต์ M3',
  stress: 'Stress',
  defl: 'การแอ่นตัวรวม',
  design: 'อัตราส่วนการออกแบบ',
};

/** Design ratio text that never rounds a passing member up to 1.00 or a failing one down to 1.00. */
export function ratioText(r: number): string {
  if (!Number.isFinite(r)) return '–';
  const v = r <= 1 ? Math.floor(r * 100) / 100 : Math.ceil(r * 100) / 100;
  return v.toFixed(2);
}
