import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown, CircleAlert, CircleCheck, CircleX, Inbox, LayoutGrid, ListFilter, Loader2, MapPin, RotateCcw, Search,
  SearchX, SlidersHorizontal, Table2, Terminal, X,
} from "lucide-react";
import MultiSelect from "./MultiSelect.jsx";
import SupplierCard from "./SupplierCard.jsx";
import SupplierTable from "./SupplierTable.jsx";
import { Banner, Button, EmptyState, ICON, IconButton, Segmented, Skeleton } from "./ui.jsx";
import { useDebounce } from "../hooks.js";
import { BUSINESS, CAPABILITY, DEFAULT_RF, SORTS, activeResultFilters, applyResultFilters } from "../lib.js";

const PAGE = 10;

/* ------------------------------------------------------------------ status */
export function StatusBar({ job }) {
  const total = job.results.length;
  const done = job.results.filter((r) => r.done).length;
  const count = job.results.reduce((n, r) => n + r.suppliers.length, 0);
  const live = job.status === "queued" || job.status === "running";
  const last = job.log[job.log.length - 1];
  const Icon = live ? Loader2 : job.status === "completed" ? CircleCheck : CircleX;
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
    </div>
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
          <div className="field fx" style={{ flex: "0 0 168px" }}>
            <label className="field-label" htmlFor="rf-sort"><span>Sort</span></label>
            <div className="input-wrap">
              <ArrowUpDown size={ICON.md} />
              <select id="rf-sort" className="select" style={{ paddingLeft: 34 }} value={rf.sort} onChange={(e) => setRf((p) => ({ ...p, sort: e.target.value }))}>
                {SORTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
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
function ProductSection({ result, jobId, rf, view, onOpen, clearFilters, noFilters }) {
  const [visible, setVisible] = useState(PAGE);
  const sig = JSON.stringify(rf);
  useEffect(() => setVisible(PAGE), [sig]);

  const rows = useMemo(() => applyResultFilters(result.suppliers, rf), [result.suppliers, rf]);
  const shown = rows.slice(0, visible).map((s) => ({ s, rank: result.suppliers.indexOf(s) + 1 }));
  const searching = !result.done;

  return (
    <section className="section" aria-label={result.product}>
      <div className="section-head">
        <h2 className="section-title">
          {result.product}
          {result.location && <span className="badge badge-primary"><MapPin size={ICON.sm} />{result.location}</span>}
          <span className="section-count">{rows.length === result.suppliers.length ? result.suppliers.length : `${rows.length} of ${result.suppliers.length}`}</span>
          {searching && <span className="badge badge-neutral"><Loader2 size={ICON.sm} className="spin" />Searching…</span>}
        </h2>
      </div>
      {result.search_terms?.length > 0 && (
        <div className="section-terms">
          Searched as: {result.search_terms.map((t) => <span key={t} className="tag">{t}</span>)}
        </div>
      )}
      <div className="section-body">
        {result.suppliers.length === 0 && searching && (
          <div className="cards" aria-label="Loading results">
            {[0, 1, 2].map((i) => (
              <div className="card" key={i}><Skeleton h={18} w="55%" /><Skeleton h={12} w="35%" /><Skeleton h={34} /><Skeleton h={64} /></div>
            ))}
          </div>
        )}
        {result.suppliers.length === 0 && !searching && (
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
          <div className="cards">
            {shown.map(({ s, rank }) => <SupplierCard key={s.name} s={s} rank={rank} jobId={jobId} product={result.product} done={result.done} onOpen={(sup) => onOpen(result.product, sup)} />)}
          </div>
        ) : (
          <SupplierTable rows={shown} onOpen={(sup) => onOpen(result.product, sup)} />
        ))}
        {rows.length > visible && (
          <div className="show-more">
            <Button onClick={() => setVisible((v) => v + PAGE)}>Show {Math.min(PAGE, rows.length - visible)} more <span className="muted">({rows.length - visible} left)</span></Button>
          </div>
        )}
      </div>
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
  const shown = all.reduce((n, r) => n + applyResultFilters(r.suppliers, effective).length, 0);
  const stateOptions = useMemo(
    () => [...new Set(all.flatMap((r) => r.suppliers.map((s) => s.state)).filter(Boolean))].sort(),
    [all]);
  const clearFilters = () => setRf(DEFAULT_RF);

  return (
    <>
      <StatusBar job={job} />
      {(job.error || error) && (
        <Banner tone="danger" icon={CircleAlert} title={job.status === "failed" ? "The search could not finish" : "Something went wrong"}>
          {job.error || error}
        </Banner>
      )}
      {total > 0 && (
        <FilterBar rf={rf} setRf={setRf} view={view} setView={setView} stateOptions={stateOptions} shown={shown} total={total} />
      )}
      {all.map((r) => (
        <ProductSection key={r.product} result={r} jobId={job.id} rf={effective} view={view} onOpen={onOpen}
                        clearFilters={clearFilters} noFilters={activeResultFilters(rf) === 0} />
      ))}
      {job.log.length > 0 && (
        <details className="log">
          <summary><Terminal size={ICON.md} /> Activity log <span className="muted">({job.log.length} steps)</span></summary>
          <pre>{job.log.join("\n")}</pre>
        </details>
      )}
    </>
  );
}
