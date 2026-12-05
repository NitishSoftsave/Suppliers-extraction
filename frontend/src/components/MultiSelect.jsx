import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Plus, X } from "lucide-react";
import { ICON } from "./ui.jsx";

const norm = (s) => s.trim().toLowerCase();

/**
 * Searchable multi-select. Type to filter, Up/Down + Enter to pick, Backspace removes the last chip.
 * `creatable` also accepts free text (Enter, comma or leaving the field), as cities need.
 */
export default function MultiSelect({ label, icon: Icon, options, value, onChange, placeholder, creatable = false, emptyText = "No matches" }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState(null);
  const root = useRef(null);
  const control = useRef(null);
  const input = useRef(null);
  const id = useId();

  const has = (list, v) => list.some((x) => norm(x) === norm(v));
  const filtered = useMemo(() => options.filter((o) => norm(o).includes(norm(q))), [options, q]);
  const canCreate = creatable && q.trim() && !has(options, q) && !has(value, q);
  const items = useMemo(
    () => [...(canCreate ? [{ create: true, label: q.trim() }] : []), ...filtered.map((o) => ({ label: o }))],
    [canCreate, filtered, q]);

  useEffect(() => setActive(0), [q, open]);

  // Keep the newest chip (and the typing field) in view when the chip area is capped and scrolls.
  const chips = useRef(null);
  const count = useRef(value.length);
  useEffect(() => {
    if (value.length > count.current && chips.current) chips.current.scrollTop = chips.current.scrollHeight;
    count.current = value.length;
  }, [value.length]);

  // Position the list under (or above) the control; follow it on scroll / resize.
  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = () => {
      const r = control.current.getBoundingClientRect();
      const below = window.innerHeight - r.bottom;
      const up = below < 240 && r.top > below;
      setRect({ left: r.left, width: r.width, ...(up ? { bottom: window.innerHeight - r.top + 4, maxHeight: Math.min(280, r.top - 12) } : { top: r.bottom + 4, maxHeight: Math.min(280, below - 12) }) });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open, value.length]);

  function toggle(v) {
    onChange(has(value, v) ? value.filter((x) => norm(x) !== norm(v)) : [...value, v]);
  }
  function commit(raw) {
    const names = raw.split(",").map((s) => s.trim()).filter(Boolean).filter((n) => !has(value, n));
    if (names.length) onChange([...value, ...names]);
    setQ("");
  }
  function onKey(e) {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((i) => Math.min(i + 1, items.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter") {
      e.preventDefault();
      const it = items[active];
      if (open && it) { it.create ? commit(it.label) : toggle(it.label); if (!it.create) setQ(""); }
      else if (creatable && q.trim()) commit(q);
    } else if (e.key === "Escape") { setOpen(false); }
    else if (e.key === "Backspace" && !q && value.length) onChange(value.slice(0, -1));
  }
  function onBlur(e) {
    if (root.current?.contains(e.relatedTarget) || e.relatedTarget?.closest?.(".ms-list")) return;
    setOpen(false);
    if (creatable && q.trim()) commit(q);
  }
  useEffect(() => {
    if (!open) return undefined;
    const el = document.getElementById(`${id}-opt-${active}`);
    el?.scrollIntoView({ block: "nearest" });
    return undefined;
  }, [active, open, id]);

  return (
    <div className="field" ref={root} onBlur={onBlur}>
      {label && (
        <div className="field-label">
          <label htmlFor={id}>{label}</label>
          {value.length > 0 && (
            <span className="ms-meta">
              <span className="ms-count">{value.length} selected</span>
              <button type="button" className="ms-clear" onClick={() => { onChange([]); setQ(""); }}>Clear</button>
            </span>
          )}
        </div>
      )}
      <div className={`ms-control ${value.length ? "has-value" : ""}`} ref={control} onClick={() => { input.current?.focus(); setOpen(true); }}>
        {Icon && <Icon size={ICON.md} className="ms-ico" />}
        <div className="ms-chips" ref={chips}>
          {value.map((v) => (
            <span className="chip" key={v}>
              <span>{v}</span>
              <button type="button" aria-label={`Remove ${v}`} onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => { e.stopPropagation(); toggle(v); }}><X size={12} /></button>
            </span>
          ))}
          <input id={id} ref={input} role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list"
                 value={q} placeholder={value.length ? "" : placeholder} autoComplete="off"
                 onChange={(e) => { const v = e.target.value; if (creatable && v.endsWith(",")) commit(v); else { setQ(v); setOpen(true); } }}
                 onKeyDown={onKey} onFocus={() => setOpen(true)} />
        </div>
        <ChevronDown size={ICON.md} className={`ms-caret ${open ? "flip" : ""}`} />
      </div>
      {open && rect && createPortal(
        <ul id={`${id}-list`} role="listbox" aria-multiselectable="true" className="ms-list" style={rect}
            onMouseDown={(e) => e.preventDefault()}>
          {items.length === 0 && <li className="ms-empty">{emptyText}</li>}
          {items.map((it, i) => {
            const selected = !it.create && has(value, it.label);
            return (
              <li key={`${it.create ? "new:" : ""}${it.label}`} id={`${id}-opt-${i}`} role="option" aria-selected={selected}
                  className={`ms-opt ${i === active ? "active" : ""} ${selected ? "selected" : ""}`}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => { if (it.create) commit(it.label); else { toggle(it.label); setQ(""); input.current?.focus(); } }}>
                {it.create ? <><Plus size={ICON.md} /> Add “{it.label}”</> : <>{it.label}{selected && <Check size={ICON.md} className="ms-check" />}</>}
              </li>
            );
          })}
        </ul>, document.body)}
    </div>
  );
}
