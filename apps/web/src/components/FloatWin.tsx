import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

let frontWindow: HTMLElement | null = null;
function bringToFront(windowElement: HTMLElement) {
  if (frontWindow === windowElement) return;
  if (frontWindow) delete frontWindow.dataset.front;
  frontWindow = windowElement;
  windowElement.dataset.front = 'true';
}

/** A movable tool window that stays open while you work in the model. */
export default function FloatWin({ title, onClose, children, width = 420, x = 80, y = 120, footer, centered = false }: { title: string; onClose: () => void; children: ReactNode; width?: number; x?: number; y?: number; footer?: ReactNode; centered?: boolean }) {
  const [pos, setPos] = useState(centered ? null : { x, y });
  const panel = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    bringToFront(element);
    return () => { if (frontWindow === element) frontWindow = null; };
  }, []);
  useLayoutEffect(() => {
    if (centered && body.current && panel.current) {
      body.current.scrollTop = 0;
      bringToFront(panel.current);
    }
  }, [centered, title]);
  const activate = () => { if (panel.current) bringToFront(panel.current); };
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const style = pos ? {
    width,
    left: `clamp(8px, ${pos.x}px, max(8px, calc(100vw - ${width}px - 8px)))`,
    top: `max(calc(var(--workspace-controls-height, 0px) + var(--view-switch-height, 0px)), ${pos.y}px)`,
  } : { width };
  return (
    <section ref={panel} onPointerDownCapture={activate} onFocusCapture={activate} className={`floatwin fadein${centered ? ' floatwin--review' : ''}${pos ? '' : ' floatwin--centered'}`} role="dialog" aria-label={title} style={style}>
      <header className="floatwin-title"
        onPointerDown={(e) => {
          if (e.button !== 0 || !panel.current) return;
          const box = panel.current.getBoundingClientRect();
          drag.current = { dx: e.clientX - box.left, dy: e.clientY - box.top };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const maxY = window.innerHeight - (centered ? Math.min(panel.current?.offsetHeight ?? 40, 560) : 40) - 8;
          setPos({ x: Math.max(8, e.clientX - drag.current.dx), y: Math.max(8, Math.min(maxY, e.clientY - drag.current.dy)) });
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}>
        <span>{title}</span>
        <button className="icon-btn" style={{ width: 28, height: 28 }} onPointerDown={(e) => e.stopPropagation()} onClick={onClose} aria-label={`ปิด ${title}`}><X size={15} /></button>
      </header>
      <div className="floatwin-body" ref={body}>{children}</div>
      {footer && <footer className="floatwin-foot">{footer}</footer>}
    </section>
  );
}
