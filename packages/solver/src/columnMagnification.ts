export interface NonswayColumnLengths {
  /** Unsupported lengths for flexure about local axes 2 and 3, metres. */
  length2: number; length3: number;
  k2: number; k3: number;
  /** Sustained axial load fraction for the same factored load combination. */
  sustained: number;
}

interface NonswayInput extends NonswayColumnLengths {
  /** Section dimensions in mm. h is the flexural depth about local axis 3. */
  b: number; h: number;
  Ec: number;
  Pu: number; Mu2: number; Mu3: number;
}

interface MagnificationAxis {
  A: number; Ig: number; radius: number; effectiveLength: number;
  slenderness: number; EI: number; Pc: number; firstOrderMoment: number;
  minimum?: number; factor?: number; moment?: number;
  status: 'waived' | 'unstable' | 'above-limit' | 'magnified';
}

/** ACI 318-19 nonsway procedure with the conservative envelope Cm = 1 and a kℓu/r ≤ 22 waiver. */
export function nonswayColumnMagnification(input: NonswayInput) {
  const { b, h, Ec, Pu, Mu2, Mu3, length2, length3, k2, k3, sustained } = input;
  if (![b, h, Ec, length2, length3, k2, k3].every((x) => Number.isFinite(x) && x > 0)
    || ![Pu, Mu2, Mu3, sustained].every(Number.isFinite) || sustained < 0 || sustained > 1) return null;
  const axis = (depth: number, width: number, length: number, k: number, firstOrderMoment: number): MagnificationAxis => {
    const A = depth * width;
    const Ig = width * depth ** 3 / 12;
    const radius = Math.sqrt(Ig / A);
    const effectiveLength = k * length * 1000;
    const slenderness = effectiveLength / radius;
    const EI = 0.4 * Ec * Ig / (1 + sustained);
    const Pc = Math.PI ** 2 * EI / effectiveLength ** 2 / 1000;
    const base = { A, Ig, radius, effectiveLength, slenderness, EI, Pc, firstOrderMoment };
    if (Pu <= 0 || slenderness <= 22) return { ...base, factor: 1, moment: firstOrderMoment, status: 'waived' as const };
    const minimum = Pu * (15 + 0.03 * depth) / 1000;
    const denominator = 1 - Pu / (0.75 * Pc);
    if (denominator <= 0) return { ...base, minimum, status: 'unstable' as const };
    const factor = Math.max(1, 1 / denominator);
    const status = factor > 1.4 ? 'above-limit' as const : 'magnified' as const;
    return { ...base, minimum, factor, moment: factor * Math.max(firstOrderMoment, minimum), status };
  };
  return {
    axis2: axis(b, h, length2, k2, Math.abs(Mu2)),
    axis3: axis(h, b, length3, k3, Math.abs(Mu3)),
  };
}
