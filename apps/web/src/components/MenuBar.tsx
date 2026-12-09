import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronRight } from 'lucide-react';

export interface MenuItem {
  label?: string;
  hint?: string;
  icon?: ReactNode;
  run?: () => void;
  disabled?: boolean;
  checked?: boolean;
  items?: MenuItem[];
  sep?: boolean;
}
export interface Menu { label: string; items: MenuItem[] }

function List({ items, onDone, sub = false }: { items: MenuItem[]; onDone: () => void; sub?: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div role="menu" className="menu-list" style={sub ? { position: 'absolute', left: '100%', top: -5 } : undefined}>
      {items.map((it, k) => it.sep ? <div key={k} className="menu-sep" role="separator" /> : (
        <div key={k} style={{ position: 'relative' }} onMouseEnter={() => setOpen(it.items ? k : null)}>
          <button role="menuitem" className="menu-item" disabled={it.disabled} aria-haspopup={!!it.items}
            onClick={() => { if (it.items) { setOpen(open === k ? null : k); return; } it.run?.(); onDone(); }}>
            <span className="menu-ico">{it.checked ? <Check size={14} /> : it.icon}</span>
            <span style={{ flex: 1 }}>{it.label}</span>
            {it.hint && <span className="menu-hint">{it.hint}</span>}
            {it.items && <ChevronRight size={14} />}
          </button>
          {it.items && open === k && <List items={it.items} onDone={onDone} sub />}
        </div>
      ))}
    </div>
  );
}

/** Desktop-style menu bar: click a title to open, then hover moves between menus. */
export default function MenuBar({ menus }: { menus: Menu[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open === null) return;
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div ref={ref} className="menubar" role="menubar">
      {menus.map((m, k) => (
        <div key={m.label} style={{ position: 'relative' }}>
          <button role="menuitem" className="menubar-title" aria-expanded={open === k} onClick={() => setOpen(open === k ? null : k)} onMouseEnter={() => open !== null && setOpen(k)}>{m.label}</button>
          {open === k && <div style={{ position: 'absolute', left: 0, top: '100%', zIndex: 80 }}><List items={m.items} onDone={() => setOpen(null)} /></div>}
        </div>
      ))}
    </div>
  );
}
