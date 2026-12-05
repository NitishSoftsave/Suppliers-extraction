import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { EllipsisVertical } from "lucide-react";
import { ICON, Tooltip } from "./ui.jsx";

/**
 * Three-dot menu for one row. items: [{ label, icon, onSelect }]. Opens under the button (or above when there is no room),
 * Up/Down/Home/End move, Enter or Space picks, Esc or an outside click closes it and returns focus to the button.
 */
export default function ActionMenu({ label = "More actions", items }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState(null);
  const btn = useRef(null);
  const list = useRef(null);
  const id = useId();

  useLayoutEffect(() => {
    if (!open) return undefined;
    const r = btn.current.getBoundingClientRect();
    const h = items.length * 40 + 12;
    const up = window.innerHeight - r.bottom < h + 12 && r.top > h + 12;
    setPos({ right: Math.max(8, window.innerWidth - r.right), ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }) });
    return undefined;
  }, [open, items.length]);

  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpen(false);
    const onDown = (e) => { if (!btn.current?.contains(e.target) && !list.current?.contains(e.target)) close(); };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true); // the table or the page moved: the menu would float in the wrong place
    return () => { document.removeEventListener("mousedown", onDown); window.removeEventListener("resize", close); window.removeEventListener("scroll", close, true); };
  }, [open]);

  useEffect(() => { if (open && pos) list.current?.querySelector(`[data-i="${active}"]`)?.focus(); }, [open, pos, active]);

  const openMenu = () => { setActive(0); setOpen(true); };
  const closeMenu = (refocus = true) => { setOpen(false); if (refocus) btn.current?.focus(); };
  const pick = (it) => { closeMenu(false); it.onSelect(); };

  function onKey(e) {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => (i + 1) % items.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => (i - 1 + items.length) % items.length); }
    else if (e.key === "Home") { e.preventDefault(); setActive(0); }
    else if (e.key === "End") { e.preventDefault(); setActive(items.length - 1); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(); }
    else if (e.key === "Tab") closeMenu(false);
  }

  return (
    <>
      <Tooltip text={label}>
        <button ref={btn} type="button" className="btn-icon menu-trigger" aria-label={label} aria-haspopup="menu" aria-expanded={open}
                aria-controls={open ? `${id}-menu` : undefined}
                onClick={(e) => { e.stopPropagation(); open ? closeMenu(false) : openMenu(); }}
                onKeyDown={(e) => { if (e.key === "ArrowDown" && !open) { e.preventDefault(); openMenu(); } }}>
          <EllipsisVertical size={ICON.lg} />
        </button>
      </Tooltip>
      {open && pos && createPortal(
        <div ref={list} id={`${id}-menu`} role="menu" aria-label={label} className="menu" style={pos} onKeyDown={onKey}
             onClick={(e) => e.stopPropagation()}>
          {items.map((it, i) => (
            <button key={it.label} type="button" role="menuitem" data-i={i} tabIndex={i === active ? 0 : -1} className="menu-item"
                    onMouseEnter={() => setActive(i)} onClick={() => pick(it)}>
              {it.icon && <it.icon size={ICON.md} />}{it.label}
            </button>
          ))}
        </div>, document.body)}
    </>
  );
}
