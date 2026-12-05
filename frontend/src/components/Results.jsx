import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownAZ, ArrowDownWideNarrow, ArrowLeft, ArrowRight, ArrowUpDown, BadgeCheck, CircleAlert, CircleCheck, CircleX, Inbox,
  LayoutGrid, ListFilter, Loader2, MapPin, RotateCcw, Search, SearchX, SlidersHorizontal, Table2, Terminal, X,
} from "lucide-react";
import MultiSelect from "./MultiSelect.jsx";
import Select from "./Select.jsx";
import SupplierCard from "./SupplierCard.jsx";
import SupplierTable from "./SupplierTable.jsx";
import { Banner, Button, EmptyState, ICON, IconButton, ScrollFrame, Segmented, Skeleton } from "./ui.jsx";
import { useDebounce } from "../hooks.js";
import { BUSINESS, CAPABILITY, DEFAULT_RF, SORTS, activeResultFilters, applyResultFilters } from "../lib.js";

const PAGE = 10;
const COMPLETE_HIDE_MS = 3000; // how long "Search complete" stays before it disappears
const SORT_ICON = { best: BadgeCheck, score: ArrowDownWideNarrow, name: ArrowDownAZ };

/* ------------------------------------------------------------------ status */
export function StatusBar({ job }) {
  const total = job.results.length;
  const done = job.results.filter((r) => r.done).length;
  const count = job.results.reduce((n, r) => n + r.suppliers.length, 0);
  const live = job.status === "queued" || job.status === "running";
  const last = job.log[job.log.length - 1];
  const Icon = live ? Loader2 : job.status === "completed" ? CircleCheck : CircleX;
  const pct = live ? Math.max(8, (done / Math.max(total, 1)) * 100) : 100;

  // "Search complete" is only a confirmation: show it briefly after a search we watched finish, then remove it.
  // A finished job restored on page load (never seen running) shows nothing. Failures stay visible.
  const completed = job.status === "completed";
  const seenLive = useRef(live);
  if (live) seenLive.current = true;
  const [gone, setGone] = useState(false);
  useEffect(() => { if (live) setGone(false); }, [live]);
  useEffect(() => {
    if (!completed || !seenLive.current) return undefined;
    const t = setTimeout(() => setGone(true), COMPLETE_HIDE_MS);
    return () => clearTimeout(t);
  }, [completed, job.id]);
  if (completed && (gone || !seenLive.current)) return null;

  return (
    <div className="statusbar" role="status" aria-live="polite">
      <div className="st-main">
        <span className={`st-icon ${live ? "running" : job.status}`}><Icon size={ICON.lg} className={live ? "spin" : ""} /></span>
        <div style={{ minWidth: 0 }}>
          <div className="st-title">
            {job.status === "queued" && "Starting search…"}
            {job.status === "running" && `Searching… ${done} of ${total} ${total === 1 ? "product" : "products"} done`}
            {job.status === "completed" && "Search complete"}
            {job.status === "failed" && "Search failed"}
          </div>
          <div className="st-detail" title={last}>
            {live ? (last || "Waiting for the first results…") : `${count} ${count === 1 ? "supplier" : "suppliers"} across ${total} ${total === 1 ? "product" : "products"}`}
          </div>
        </div>
      </div>
      <div className={`progress ${live ? "live" : job.status}`} aria-hidden="true"><i style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

/* ---------------------------------------------- multi-product navigator */
/** Product tabs: one product is shown at a time. Arrow keys move between tabs; the panel below is the active product. */
function ProductRail({ results, active, onSelect }) {
  const onKey = (e) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : e.key === "Home" ? "first" : e.key === "End" ? "last" : 0;
    if (!step) return;
    e.preventDefault();
    const i = step === "first" ? 0 : step === "last" ? results.length - 1 : (active + step + results.length) % results.length;
    onSelect(i);
    requestAnimationFrame(() => document.getElementById(`ptab-${i}`)?.focus());
  };
  return (
    <nav className="rail" aria-label="Products in this search">
      <div className="rail-list" role="tablist" aria-label="Products" onKeyDown={onKey}>
        {results.map((r, i) => (
          <button key={r.product} id={`ptab-${i}`} type="button" role="tab" aria-selected={i === active} aria-controls="product-panel"
                  tabIndex={i === active ? 0 : -1} className={`rail-chip ${i === active ? "on" : ""}`} onClick={() => onSelect(i)}>
            {r.done ? <CircleCheck size={ICON.md} className="ok" /> : <Loader2 size={ICON.md} className="spin" />}
            <span className="nm">{r.product}</span>
            <span className="n">{r.suppliers.length}</span>
          </button>
        ))}
      </div>
      <span className="rail-pos" aria-hidden="true">{active + 1} / {results.length}</span>
    </nav>
  );
}

/** Previous / next product, at the end of each product page. */
function Pager({ results, active, onSelect }) {
  const prev = results[active - 1];
  const next = results[active + 1];
  return (
    <nav className="pager" aria-label="Move between products">
      {prev ? (
        <button type="button" className="pager-btn prev" onClick={() => onSelect(active - 1)}>
          <ArrowLeft size={ICON.lg} />
          <span><small>Previous product</small><b>{prev.product}</b></span>
        </button>
      ) : <span />}
      <span className="pager-dots" aria-hidden="true">
        {results.map((r, i) => <i key={r.product} className={i === active ? "on" : ""} />)}
      </span>
      {next ? (
        <button type="button" className="pager-btn next" onClick={() => onSelect(active + 1)}>
          <span><small>Next product</small><b>{next.product}</b></span>
          <ArrowRight size={ICON.lg} />
        </button>
      ) : <span />}
    </nav>
  );
}

/* ------------------------------------------------------------- filter bar */
function FilterBar({ rf, setRf, view, setView, stateOptions, shown, total }) {
  const text = rf.text; // the input shows the live value; Results debounces it before filtering
  const setText = (v) => setRf((p) => ({ ...p, text: v }));
  const [open, setOpen] = useState(false); // small screens: secondary filters are collapsed behind a toggle
  const n = activeResultFilters(rf);
  const clear = () => setRf(DEFAULT_RF);
  const capOptions = [{ value: "all", label: "All" }, ...["confirmed", "likely", "unverified"].map((v) => ({ value: v, label: CAPABILITY[v].label, tip: CAPABILITY[v].tip }))];

  return (
    <div className="section" role="search" aria-label="Filter results">
      <div className={`filterbar ${open ? "" : "collapsed"}`} style={{ borderTop: 0 }}>
        <div className="filter-row">
          <div className="field grow">
            <label className="field-label" htmlFor="rf-text">Filter results</label>
            <div className="input-wrap">
              <Search size={ICON.md} />
              <input id="rf-text" className="input" value={text} onChange={(e) => setText(e.target.value)}
                     placeholder="Name, product, process, material, city…" />
              {text && <span className="input-clear"><IconButton icon={X} label="Clear text" onClick={() => setText("")} /></span>}
            </div>
          </div>
          <button type="button" className="btn btn-secondary filter-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
            <SlidersHorizontal size={ICON.md} /> Filters {n > 0 && <span className="count-pill">{n}</span>}
          </button>
          <div className="field auto fx">
            <span className="field-label">Match</span>
            <Segmented label="Match level" options={capOptions} value={rf.cap} onChange={(cap) => setRf((p) => ({ ...p, cap }))} />
          </div>
          <div className="fx" style={{ flex: "0 0 176px" }}>
            <Select label="Sort" icon={ArrowUpDown} value={rf.sort} onChange={(sort) => setRf((p) => ({ ...p, sort }))}
                    options={SORTS.map((o) => ({ ...o, icon: SORT_ICON[o.value] }))} />
          </div>
        </div>
        <div className="filter-row fx">
          <div className="grow">
            <MultiSelect label="Location" icon={MapPin} options={stateOptions} value={rf.states}
                         onChange={(states) => setRf((p) => ({ ...p, states }))} placeholder="Any state" emptyText="No states in these results" />
          </div>
          <div className="grow">
            <MultiSelect label="Business type" icon={ListFilter} options={Object.values(BUSINESS)} value={rf.types.map((t) => BUSINESS[t])}
                         onChange={(labels) => setRf((p) => ({ ...p, types: labels.map((l) => Object.keys(BUSINESS).find((k) => BUSINESS[k] === l)) }))}
                         placeholder="Any type" />
          </div>
        </div>
        <div className="filter-meta">
          <span>Showing <b>{shown}</b> of <b>{total}</b> suppliers</span>
          {n > 0 && <Button variant="ghost" size="sm" icon={RotateCcw} onClick={clear}>Clear {n} {n === 1 ? "filter" : "filters"}</Button>}
          <span style={{ marginLeft: "auto" }}>
            <Segmented label="Result layout" value={view} onChange={setView}
                       options={[{ value: "cards", label: "Cards", icon: LayoutGrid, tip: "Rich cards with AI Summary" },
                                 { value: "table", label: "Table", icon: Table2, tip: "Compact comparison table" }]} />
          </span>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------- one product section */
function ProductSection({ result, index, jobId, rf, view, onOpen, clearFilters, noFilters, footer, failed }) {
  const [visible, setVisible] = useState(PAGE);
  const sig = JSON.stringify(rf);
  useEffect(() => setVisible(PAGE), [sig]);

  const rows = useMemo(() => applyResultFilters(result.suppliers, rf), [result.suppliers, rf]);
  const shown = rows.slice(0, visible).map((s) => ({ s, rank: result.suppliers.indexOf(s) + 1 }));
  const searching = !result.done && !failed; // a failed job never finishes its products: stop the spinners

  return (
    <section className="section" id="product-panel" role="tabpanel" aria-labelledby={`ptab-${index}`} aria-label={result.product} tabIndex={-1}>
      <div className="section-head">
        <h2 className="section-title">
          {result.product}
          {result.location && <span className="badge badge-primary loc-badge" title={result.location}><MapPin size={ICON.sm} /><span>{result.location}</span></span>}
          {!(searching && result.suppliers.length === 0) && (
            <span className="section-count">{rows.length === result.suppliers.length ? result.suppliers.length : `${rows.length} of ${result.suppliers.length}`}</span>
          )}
        </h2>
        {searching && (
          <span className="sec-status" role="status">
            <Loader2 size={ICON.md} className="spin" />
            {result.suppliers.length === 0 ? "Looking for suppliers…" : `Verifying more… ${result.suppliers.length} found so far`}
          </span>
        )}
        {searching && <span className="sec-progress" aria-hidden="true" />}
      </div>
      <div className="section-body">
        {result.suppliers.length === 0 && searching && (
          <div className="cards" aria-label="Loading results">
            {[0, 1, 2].map((i) => (
              <div className="card" key={i}><Skeleton h={18} w="55%" /><Skeleton h={12} w="35%" /><Skeleton h={34} /><Skeleton h={64} /></div>
            ))}
          </div>
        )}
        {result.suppliers.length === 0 && failed && !result.done && (
          <EmptyState icon={CircleAlert} title="This search did not finish">
            <p>No results were produced for “{result.product}”. See the message above, fix it, then search again.</p>
          </EmptyState>
        )}
        {result.suppliers.length === 0 && !searching && !(failed && !result.done) && (
          <EmptyState icon={Inbox} title="No verified suppliers found">
            <p>Nothing passed verification for “{result.product}”. Try one of these:</p>
            <ul>
              <li>Switch off <b>Website-verified only</b> to see unconfirmed companies.</li>
              <li>Turn on <b>Include traders / dealers</b>.</li>
              <li>Remove the state or city filter, or search a broader product name.</li>
            </ul>
          </EmptyState>
        )}
        {result.suppliers.length > 0 && rows.length === 0 && (
          <EmptyState icon={SearchX} title="No suppliers match your filters"
                      action={!noFilters && <Button icon={RotateCcw} onClick={clearFilters}>Clear filters</Button>}>
            <p>{result.suppliers.length} {result.suppliers.length === 1 ? "supplier was" : "suppliers were"} found, but none match the filters above.</p>
          </EmptyState>
        )}
        {rows.length > 0 && (view === "cards" ? (
          <ScrollFrame label={`${result.product}: supplier list, scrollable`}>
            <div className="cards">
              {shown.map(({ s, rank }) => <SupplierCard key={s.name} s={s} rank={rank} jobId={jobId} product={result.product} done={result.done} onOpen={(sup) => onOpen(result.product, sup)} />)}
            </div>
          </ScrollFrame>
        ) : (
          <SupplierTable rows={shown} onOpen={(sup) => onOpen(result.product, sup)} />
        ))}
        {rows.length > visible && (
          <div className="show-more">
            <Button onClick={() => setVisible((v) => v + PAGE)}>Show {Math.min(PAGE, rows.length - visible)} more <span className="muted">({rows.length - visible} left)</span></Button>
          </div>
        )}
      </div>
      {footer}
    </section>
  );
}

/* ---------------------------------------------------------------- results */
export default function Results({ job, rf, setRf, view, setView, onOpen, error }) {
  const all = job.results;
  const total = all.reduce((n, r) => n + r.suppliers.length, 0);
  // Debounce only the text: typing stays instant, the lists re-filter once typing pauses (no API calls involved).
  const debouncedText = useDebounce(rf.text, 250);
  const effective = useMemo(() => ({ ...rf, text: debouncedText }), [rf, debouncedText]);
  const stateOptions = useMemo(
    () => [...new Set(all.flatMap((r) => r.suppliers.map((s) => s.state)).filter(Boolean))].sort(),
    [all]);
  const clearFilters = () => setRf(DEFAULT_RF);

  // Several products in one search: tabs + one product page at a time, previous / next at the bottom.
  const multi = all.length > 1;
  const [active, setActive] = useState(0);
  const idx = Math.min(active, all.length - 1);
  useEffect(() => { setActive(0); }, [job.id]);
  // The filter bar's "Showing X of Y" speaks about the product on screen.
  const cur = all[idx];
  const shown = cur ? applyResultFilters(cur.suppliers, effective).length : 0;
  const curTotal = cur ? cur.suppliers.length : 0;
  const select = (i) => {
    if (i === idx) return;
    setActive(i);
    // keep the reader at the top of the new product, not wherever the last one ended
    requestAnimationFrame(() => document.getElementById("product-panel")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  return (
    <>
      <StatusBar job={job} />
      {(job.error || error) && (
        <Banner tone="danger" icon={CircleAlert} title={job.status === "failed" ? "The search could not finish" : "Something went wrong"}>
          {job.error || error}
        </Banner>
      )}
      {total > 0 && (
        <FilterBar rf={rf} setRf={setRf} view={view} setView={setView} stateOptions={stateOptions} shown={shown} total={curTotal} />
      )}
      {multi && <ProductRail results={all} active={idx} onSelect={select} />}
      {all[idx] && (
        <ProductSection key={all[idx].product} result={all[idx]} index={idx} jobId={job.id} rf={effective} view={view} onOpen={onOpen}
                        clearFilters={clearFilters} noFilters={activeResultFilters(rf) === 0} failed={job.status === "failed"}
                        footer={multi ? <Pager results={all} active={idx} onSelect={select} /> : null} />
      )}
      {job.log.length > 0 && (
        <details className="log">
          <summary><Terminal size={ICON.md} /> Activity log <span className="muted">({job.log.length} steps)</span></summary>
          <pre>{job.log.join("\n")}</pre>
        </details>
      )}
    </>
  );
}
