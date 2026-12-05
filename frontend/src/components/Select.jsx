import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { ICON } from "./ui.jsx";

/**
 * Single-select dropdown that matches the app (replaces the browser's native <select> list, which ignores our
 * theme). Options: [{ value, label, hint?, icon? }]. Up/Down/Home/End move, Enter/Space pick, Esc closes.
 */
export default function Select({ label, icon: Icon, options, value, onChange, minListWidth = 272 }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState(null);
  const btn = useRef(null);
  const id = useId();
  const selectedIndex = Math.max(0, options.findIndex((o) => o.value === value));
  const current = options[selectedIndex];

  // Place the list under (or above) the button, kept inside the window; follow scroll / resize.
  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = () => {
      const r = btn.current.getBoundingClientRect();
      const width = Math.max(r.width, minListWidth);
      // left-aligned with the button when it fits, otherwise right-aligned to the button's edge; always inside the window
      const left = Math.max(8, r.left + width <= window.innerWidth - 8 ? r.left : r.right - width);
      const below = window.innerHeight - r.bottom;
      const up = below < 200 && r.top > below;
      setRect({ left, width, ...(up ? { bottom: window.innerHeight - r.top + 4, maxHeight: Math.min(320, r.top - 12) } : { top: r.bottom + 4, maxHeight: Math.min(320, below - 12) }) });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open, minListWidth]);

  // Close on outside click.
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!btn.current?.contains(e.target) && !e.target.closest?.(".ms-list")) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const openList = () => { setActive(selectedIndex); setOpen(true); };
  const pick = (i) => { onChange(options[i].value); setOpen(false); btn.current?.focus(); };

  function onKey(e) {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); openList(); }
      return;
    }
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(i + 1, options.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Home") { e.preventDefault(); setActive(0); }
    else if (e.key === "End") { e.preventDefault(); setActive(options.length - 1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(active); }
    else if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
    else if (e.key === "Tab") setOpen(false);
  }

  return (
    <div className="field">
      {label && <label className="field-label" htmlFor={id}>{label}</label>}
      <button id={id} ref={btn} type="button" className="sel-btn" role="combobox" aria-haspopup="listbox" aria-expanded={open}
              aria-controls={`${id}-list`} aria-activedescendant={open ? `${id}-opt-${active}` : undefined}
              onClick={() => (open ? setOpen(false) : openList())} onKeyDown={onKey}>
        {Icon && <Icon size={ICON.md} />}
        <span className="sel-value">{current?.label}</span>
        <ChevronDown size={ICON.md} className={`ms-caret ${open ? "flip" : ""}`} />
      </button>
      {open && rect && createPortal(
        <ul id={`${id}-list`} role="listbox" className="ms-list" style={rect} onMouseDown={(e) => e.preventDefault()}>
          {options.map((o, i) => {
            const OptIcon = o.icon;
            const selected = o.value === value;
            return (
              <li key={o.value} id={`${id}-opt-${i}`} role="option" aria-selected={selected}
                  className={`ms-opt sel-opt ${i === active ? "active" : ""} ${selected ? "selected" : ""}`}
                  onMouseEnter={() => setActive(i)} onClick={() => pick(i)}>
                {OptIcon && <span className="opt-ico"><OptIcon size={ICON.md} /></span>}
                <span className="opt-text">
                  <span className="opt-label">{o.label}</span>
                  {o.hint && <span className="opt-hint">{o.hint}</span>}
                </span>
                {selected && <Check size={ICON.md} className="ms-check" />}
              </li>
            );
          })}
        </ul>, document.body)}
    </div>
  );
}
