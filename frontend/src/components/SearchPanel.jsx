import { useEffect, useLayoutEffect, useRef } from "react";
import { Camera, Landmark, ListFilter, MapPin, Minus, Plus, RotateCcw, Search, SlidersHorizontal, Type, X } from "lucide-react";
import MultiSelect from "./MultiSelect.jsx";
import { Button, IconButton, ICON, InfoTip, Segmented, Switch } from "./ui.jsx";
import { DEFAULT_FORM, activeSearchFilters, parseProducts } from "../lib.js";

const MODES = [
  { value: "text", label: "Product name", icon: Type },
  { value: "image", label: "Photo", icon: Camera },
];

/** Left panel: everything that defines a search. Changing these never calls the API; only "Find suppliers" does. */
export default function SearchPanel({ form, patch, states, cities, running, open, onClose, onSubmit }) {
  const active = activeSearchFilters(form);
  const typed = form.productsText.split("\n").filter((p) => p.trim()).length;
  const lines = parseProducts(form.productsText).length;
  const repeats = typed - lines;

  // The box grows with what you type (up to ~6 lines), then scrolls inside.
  const area = useRef(null);
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [form.productsText, form.mode, open]);

  // Phones / tablets: the panel is an off-canvas drawer. While it is open the page behind must not scroll,
  // and Escape closes it. (The lock is released if the window grows past the drawer breakpoint.)
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open || typeof window.matchMedia !== "function") return undefined;
    const mq = window.matchMedia("(max-width: 900px)");
    const before = document.body.style.overflow;
    const sync = () => { document.body.style.overflow = mq.matches ? "hidden" : before; };
    const onKey = (e) => { if (e.key === "Escape" && mq.matches) closeRef.current(); };
    sync();
    mq.addEventListener("change", sync);
    document.addEventListener("keydown", onKey);
    return () => {
      mq.removeEventListener("change", sync);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = before;
    };
  }, [open]);

  function removeFilter(f) {
    if (f.kind === "state") patch({ states: form.states.filter((x) => x !== f.value) });
    else if (f.kind === "city") patch({ cities: form.cities.filter((x) => x !== f.value) });
    else if (f.kind === "limit") patch({ limit: DEFAULT_FORM.limit });
    else if (f.kind === "traders") patch({ includeTraders: DEFAULT_FORM.includeTraders });
    else if (f.kind === "ai") patch({ useAi: DEFAULT_FORM.useAi });
    else if (f.kind === "verified") patch({ verifiedOnly: DEFAULT_FORM.verifiedOnly });
  }
  function clearAll() {
    patch({ states: [], cities: [], limit: DEFAULT_FORM.limit, includeTraders: false, useAi: true, verifiedOnly: true });
  }
  const setLimit = (n) => patch({ limit: Math.min(50, Math.max(1, n)) });

  return (
    <aside className={`panel ${open ? "open" : ""}`} aria-label="Search and filters">
      <form onSubmit={onSubmit} style={{ display: "contents" }}>
        <div className="panel-head">
          <h2 className="panel-title">
            <span className="panel-title-ico"><SlidersHorizontal size={ICON.md} /></span>
            Search
            {active.length > 0 && <span className="count-pill" title="Active filters">{active.length}</span>}
          </h2>
          <span style={{ display: "flex", gap: 4 }}>
            {active.length > 0 && <Button variant="ghost" size="sm" icon={RotateCcw} onClick={clearAll}>Reset</Button>}
            <span className="menu-btn"><IconButton icon={X} label="Close panel" onClick={onClose} /></span>
          </span>
        </div>

        <div className="panel-modes">
          <Segmented full label="Search by" options={MODES} value={form.mode} onChange={(mode) => patch({ mode })} />
        </div>

        <div className="panel-body">
          {form.mode === "text" && (
            <div className="field">
              <label className="field-label" htmlFor="products">
                <span className="field-label-main">Products to source <InfoTip text="One product per line. Put a place in the line (“Forgings in Pune”) to override the location below." /></span>
                <span className="field-count">{lines} {lines === 1 ? "product" : "products"}</span>
              </label>
              <textarea id="products" ref={area} className="textarea" rows={3} title="Ctrl+Enter to search" value={form.productsText}
                        placeholder={"Ring rolling\nForgings in Pune\nSteel sheets in Karnataka or Maharashtra"}
                        onChange={(e) => patch({ productsText: e.target.value })}
                        onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") onSubmit(e); }} />
              {repeats > 0 && <span className="field-hint field-warn">{repeats} repeated {repeats === 1 ? "line is" : "lines are"} ignored.</span>}
              <span className="field-hint">One product per line</span>
            </div>
          )}

          <div className="panel-group">
            <div className="group-title"><MapPin size={ICON.sm} /> Location <InfoTip text="A city inside a chosen state searches only that city." /></div>
            <MultiSelect label="States (any of)" icon={Landmark} options={states} value={form.states}
                         onChange={(v) => patch({ states: v })} placeholder="All India" />
            <MultiSelect label="Cities (any of)" icon={MapPin} options={cities} value={form.cities} creatable
                         onChange={(v) => patch({ cities: v })} placeholder="Search or type a city" />
          </div>

          <div className="panel-group">
            <div className="group-title"><ListFilter size={ICON.sm} /> Results</div>
            <div className="field-row">
              <label className="field-label" htmlFor="limit">
                <span className="field-label-main">Suppliers per product</span>
                <span className="field-hint">Between 1 and 50</span>
              </label>
              <div className="stepper">
                <button type="button" aria-label="Fewer suppliers" disabled={Number(form.limit) <= 1} onClick={() => setLimit(Number(form.limit) - 1)}><Minus size={ICON.md} /></button>
                <input id="limit" type="number" min={1} max={50} value={form.limit}
                       onChange={(e) => patch({ limit: e.target.value === "" ? "" : Number(e.target.value) })}
                       onBlur={() => setLimit(Number(form.limit) || 10)} />
                <button type="button" aria-label="More suppliers" disabled={Number(form.limit) >= 50} onClick={() => setLimit(Number(form.limit) + 1)}><Plus size={ICON.md} /></button>
              </div>
            </div>
            <div className="switch-list">
              <Switch checked={form.verifiedOnly} onChange={(v) => patch({ verifiedOnly: v })} title="Website-verified only"
                      info="Only companies whose own website shows they make this product, and that have a phone or email."
                      description="Highest quality, fewer results" />
              <Switch checked={form.useAi} onChange={(v) => patch({ useAi: v })} title="Use AI knowledge"
                      info="Ask AI for known manufacturers. Each one is verified on Google and its own website before it is shown."
                      description="Adds well-known makers, always verified" />
              <Switch checked={form.includeTraders} onChange={(v) => patch({ includeTraders: v })} title="Include traders / dealers"
                      description="Off = manufacturers and job-work only" />
            </div>
          </div>

          {active.length > 0 && (
            <div className="panel-group">
              <div className="group-title">Active filters <InfoTip text="Remove one by clicking its ×, or use Clear to reset them all." /></div>
              <div className="active-chips">
                {active.map((f) => (
                  <span key={f.key} className={`chip ${f.kind === "city" ? "chip-city" : ""}`}>
                    <span>{f.label}</span>
                    <button type="button" aria-label={`Remove filter ${f.label}`} onClick={() => removeFilter(f)}><X size={12} /></button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="panel-foot">
          {form.mode === "text" ? (
            <Button type="submit" variant="primary" size="lg" block icon={Search} loading={running}>
              {running ? "Searching…" : "Find suppliers"}
            </Button>
          ) : (
            <p className="field-hint" style={{ textAlign: "center" }}>
              {running ? "Searching suppliers…" : "Upload a photo, then confirm the identified item to start the search."}
            </p>
          )}
        </div>
      </form>
    </aside>
  );
}
