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
export default function FloatWin({ title, onClose, children, width = 420, x = 80, y = 120, footer }: { title: string; onClose: () => void; children: ReactNode; width?: number; x?: number; y?: number; footer?: ReactNode }) {
  const [pos, setPos] = useState({ x, y });
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    bringToFront(element);
    return () => { if (frontWindow === element) frontWindow = null; };
  }, []);
  const activate = () => { if (panel.current) bringToFront(panel.current); };
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  return (
    <section ref={panel} onPointerDownCapture={activate} onFocusCapture={activate} className="floatwin fadein" role="dialog" aria-label={title} style={{ left: `clamp(8px, ${pos.x}px, calc(100vw - ${width}px - 8px))`, top: `max(calc(var(--workspace-controls-height, 0px) + var(--view-switch-height, 0px)), ${pos.y}px)`, width }}>
      <header className="floatwin-title"
        onPointerDown={(e) => {
          const panel = e.currentTarget.parentElement;
          drag.current = { dx: e.clientX - (panel?.offsetLeft ?? pos.x), dy: e.clientY - (panel?.offsetTop ?? pos.y) };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => { if (drag.current) setPos({ x: Math.max(0, Math.min(window.innerWidth - 120, e.clientX - drag.current.dx)), y: Math.max(0, Math.min(window.innerHeight - 40, e.clientY - drag.current.dy)) }); }}
        onPointerUp={() => { drag.current = null; }}>
        <span>{title}</span>
        <button className="icon-btn" style={{ width: 28, height: 28 }} onPointerDown={(e) => e.stopPropagation()} onClick={onClose} aria-label={`ปิด ${title}`}><X size={15} /></button>
      </header>
      <div className="floatwin-body">{children}</div>
      {footer && <footer className="floatwin-foot">{footer}</footer>}
    </section>
  );
}
