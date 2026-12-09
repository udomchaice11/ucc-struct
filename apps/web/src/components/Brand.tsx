export const DEVELOPER_NAME = 'อุดมชัย ไชยยะ';
export const APP_NAME = 'UCC STRUCT';
export const APP_VERSION = '0.4.0';

export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect x="1" y="1" width="30" height="30" rx="8" fill="var(--acc)" />
      <path d="M9 9h14M9 23h14M16 9v14" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M22 16l3 0" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity=".7" />
    </svg>
  );
}

export function Wordmark({ small = false }: { small?: boolean }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
      <Logo size={small ? 26 : 30} />
      <span style={{ fontFamily: 'var(--display)', fontWeight: 700, fontSize: small ? 16 : 18, letterSpacing: '0.01em' }}>
        UCC <span style={{ color: 'var(--acc)' }}>STRUCT</span>
      </span>
    </span>
  );
}

/** Line-art glyphs for analysis modes and design modules. */
export function Glyph({ name, color = 'currentColor', size = 56 }: { name: string; color?: string; size?: number }) {
  const p = { fill: 'none', stroke: color, strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const s = { width: size, height: size, viewBox: '0 0 64 64', 'aria-hidden': true };
  switch (name) {
    case 'building':
      return (<svg {...s}><path {...p} d="M14 24l18-10 18 10-18 10zM14 24v22l18 10 18-10V24M32 34v22M14 35l18 10 18-10" /></svg>);
    case 'general':
      return (<svg {...s}><path {...p} d="M6 46h52L32 18zM16 46l6-13M32 46V18M48 46l-6-13M22 33l10 13M42 33L32 46" /><path {...p} d="M6 46l-3 6h6zM58 46l-3 6h6z" /></svg>);
    case 'bridge':
      return (<svg {...s}><path {...p} d="M4 28h56v5H4zM4 37h56M18 37v19M46 37v19M12 56h12M40 56h12" /><path {...p} d="M12 20h14v6H12zM26 22h6l3 4h-9" /></svg>);
    case 'connection':
      return (<svg {...s}><path {...p} d="M10 6v52M22 6v52M10 6h12M10 58h12M22 22h34M22 40h34M22 22v18M27 18v26" /><circle cx="25" cy="25" r="1.6" fill={color} /><circle cx="25" cy="37" r="1.6" fill={color} /><circle cx="25" cy="31" r="1.6" fill={color} /></svg>);
    case 'detail':
      return (<svg {...s}><path {...p} d="M8 12h48v40H8z" /><path {...p} strokeDasharray="4 3" d="M14 46l12-28h12l12 28" /><path {...p} d="M14 46h36" strokeWidth={2.6} /></svg>);
    case 'section':
      return (<svg {...s}><path {...p} d="M10 54V10M10 54h46" /><path {...p} d="M10 14c20 2 34 12 38 24-2 8-14 14-38 16" /><circle cx="30" cy="36" r="2" fill={color} /></svg>);
    case 'member':
      return (<svg {...s}><path {...p} d="M32 6v52" strokeDasharray="3 4" /><path {...p} d="M32 6c10 14 10 38 0 52" /><path {...p} d="M24 6h16M24 58h16" /></svg>);
    case 'pile':
      return (<svg {...s}><path {...p} d="M8 10h48v18H8z" /><path {...p} d="M16 28v28M32 28v28M48 28v28" /><circle cx="18" cy="19" r="3" {...p} /><circle cx="33" cy="20" r="3" {...p} /><circle cx="47" cy="18" r="3" {...p} /></svg>);
    case 'prestress':
      return (<svg {...s}><path {...p} d="M4 22h56v20H4z" /><path {...p} d="M6 26c16 22 36 22 52 0" /><path {...p} d="M2 24v6M62 24v6" /></svg>);
    case 'stair':
      return (<svg {...s}><path {...p} d="M6 54h12V42h12V30h12V18h16" /><path {...p} d="M6 58l52-44" strokeDasharray="3 3" /></svg>);
    case 'wind':
      return (<svg {...s}><path {...p} d="M6 22h34a6 6 0 1 0-6-6M6 32h46a6 6 0 1 1-6 6M6 42h24" /></svg>);
    default:
      return null;
  }
}
