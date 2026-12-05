import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleAlert, Factory, KeyRound, MapPin, Moon, Phone, Search, ShieldCheck, SlidersHorizontal, Sparkles, Sun, Type, WifiOff } from "lucide-react";
import { api } from "./api.js";
import ImageSearch from "./components/ImageSearch.jsx";
import Results from "./components/Results.jsx";
import SearchPanel from "./components/SearchPanel.jsx";
import SupplierDrawer from "./components/SupplierDrawer.jsx";
import { Banner, ICON, IconButton, Tooltip } from "./components/ui.jsx";
import { useApiOnce, useJobPolling, usePersistentState, useTheme } from "./hooks.js";
import { DEFAULT_FORM, DEFAULT_RF, parseProducts, toOptions } from "./lib.js";

const LAST_JOB = "sf.lastJob";
const MAX_PRODUCTS = 10; // SearchRequest.products max_length

function ApiStatus({ health, failed }) {
  let cls = "", text = "Connecting…", tip = "Checking the backend";
  if (failed) { cls = "down"; text = "API offline"; tip = "The backend isn't reachable on port 8000."; }
  else if (health) {
    const ok = health.openai_configured && health.serper_configured;
    cls = ok ? "ok" : "warn"; text = ok ? "API ready" : "API keys missing";
    tip = ok ? "Backend is running and both API keys are set." : "Set OPENAI_API_KEY and SERPER_API_KEY in backend/.env.";
  }
  return <Tooltip text={tip} side="bottom"><span className={`api-pill ${cls}`} tabIndex={0}><i /><span>{text}</span></span></Tooltip>;
}

const EXAMPLES = ["Ring rolling", "Forgings in Pune", "Steel sheets in Karnataka or Maharashtra", "CNC machined components"];

/** Decorative sample result (a made-up company, labelled "Example") so the first screen shows what a result looks like. */
function HeroPreview() {
  return (
    <div className="hp" aria-hidden="true">
      <span className="hp-label">Example result</span>
      <div className="hp-card">
        <div className="hp-top">
          <span className="hp-av">AF</span>
          <div className="hp-id"><b>Apex Forgings Pvt Ltd</b><span><MapPin size={12} />Pune, Maharashtra · Since 1998</span></div>
          <span className="hp-score"><span>86</span></span>
        </div>
        <div className="hp-badges"><span className="ok"><ShieldCheck size={12} />Confirmed</span><span><Factory size={12} />Manufacturer</span></div>
        <div className="hp-quote"><b>CONFIRMED ON THEIR WEBSITE</b><p>“Lists ring rolling and open-die forging among its in-house processes.”</p></div>
        <div className="hp-tags"><span>Ring rolling</span><span>Open-die forging</span><span>+4</span></div>
        <div className="hp-ai"><Sparkles size={14} /><b>AI SUMMARY</b><p>Forging manufacturer in Pune. Its website lists the exact process you searched for.</p></div>
      </div>
      <span className="hp-chip c1"><Phone size={14} />Phone and email found</span>
      <span className="hp-chip c2"><ShieldCheck size={14} />Checked on own website</span>
    </div>
  );
}

function Hero({ onExample }) {
  return (
    <section className="hero">
      <span className="hero-orb" aria-hidden="true" />
      <div className="hero-grid">
        <div className="hero-copy">
          <span className="hero-eyebrow"><Sparkles size={ICON.md} /> AI proposes. Code verifies. You decide.</span>
          <h2>Find Indian manufacturers that can make <span className="grad">and deliver</span> your product</h2>
          <p>Describe what you need, or search by photo. Every company is checked against its own website, so you get a short list you can call, not keyword matches.</p>
          <div className="hero-stats">
            <span className="hero-stat"><ShieldCheck size={ICON.md} />Verified on own websites</span>
            <span className="hero-stat"><MapPin size={ICON.md} />India-only suppliers</span>
            <span className="hero-stat"><Sparkles size={ICON.md} />AI explains every match</span>
          </div>
          <div className="hero-try">
            <span className="lbl">Try:</span>
            {EXAMPLES.map((ex) => (
              <button key={ex} type="button" onClick={() => onExample(ex)}><Search size={ICON.sm} />{ex}</button>
            ))}
          </div>
        </div>
        <HeroPreview />
      </div>
      <div className="hero-steps">
        <div className="hero-step"><span className="step-ico"><Type size={ICON.lg} /></span><div><b>1. Describe it</b><span className="d">Product, process or part. Add a place if it matters.</span></div></div>
        <div className="hero-step"><span className="step-ico"><ShieldCheck size={ICON.lg} /></span><div><b>2. We verify it</b><span className="d">Capability and contacts are confirmed on each company's own site.</span></div></div>
        <div className="hero-step"><span className="step-ico"><Sparkles size={ICON.lg} /></span><div><b>3. Review with AI</b><span className="d">An AI Summary explains why each company matched.</span></div></div>
      </div>
    </section>
  );
}

export default function App() {
  const [form, setForm] = usePersistentState("sf.form", DEFAULT_FORM);
  const [rf, setRf] = usePersistentState("sf.resultFilters", DEFAULT_RF);
  const [view, setView] = usePersistentState("sf.view", "cards");
  const [job, setJob] = useState(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [sel, setSel] = useState(null); // { product, name } of the supplier open in the drawer
  const [theme, toggleTheme] = useTheme();

  const [health, healthFailed] = useApiOnce("/health", null);
  const [states] = useApiOnce("/states", []);
  const [cities] = useApiOnce("/cities", []);

  const patch = useCallback((p) => setForm((f) => ({ ...f, ...p })), [setForm]);
  const onPollError = useCallback((msg) => setError(msg), []);
  useJobPolling(job, setJob, onPollError);

  // Bring back the last search after a refresh (the backend keeps jobs in memory while it runs).
  useEffect(() => {
    const id = localStorage.getItem(LAST_JOB);
    if (!id) return;
    api.get(`/searches/${id}`).then(setJob).catch(() => localStorage.removeItem(LAST_JOB));
  }, []);

  const live = job && (job.status === "queued" || job.status === "running");
  const running = submitting || !!live;

  function startJob(j) {
    setJob(j); setRf(DEFAULT_RF); setSel(null); setError(""); setPanelOpen(false);
    try { localStorage.setItem(LAST_JOB, j.id); } catch { /* storage disabled */ }
  }

  async function submit(e) {
    e?.preventDefault();
    if (form.mode !== "text" || running) return;
    setError("");
    const products = parseProducts(form.productsText);
    if (!products.length) return setError("Enter at least one product (one per line).");
    if (products.length > MAX_PRODUCTS) return setError(`Search up to ${MAX_PRODUCTS} products at a time.`);
    setSubmitting(true);
    try {
      startJob(await api.post("/searches", { products, ...toOptions(form) }));
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  // Drawer content always reads the live job, so a still-running search keeps it fresh.
  const selected = useMemo(() => {
    if (!sel || !job) return null;
    const r = job.results.find((x) => x.product === sel.product);
    const s = r?.suppliers.find((x) => x.name === sel.name);
    return s ? { s, done: r.done } : null;
  }, [sel, job]);

  const keysMissing = health && !(health.openai_configured && health.serper_configured);

  return (
    <>
      <header className="topbar">
        <span className="menu-btn"><IconButton icon={SlidersHorizontal} label="Search & filters" onClick={() => setPanelOpen(true)} /></span>
        <div className="brand">
          <span className="brand-mark"><Factory size={ICON.lg} /></span>
          <div>
            <div className="brand-name">Supplier<em>Finder</em></div>
            <div className="brand-sub">Verified Indian manufacturers</div>
          </div>
        </div>
        <span className="topbar-spacer" />
        <ApiStatus health={health} failed={healthFailed} />
        <Tooltip text={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"} side="bottom">
          <button type="button" className="theme-btn" aria-label="Toggle colour theme" onClick={toggleTheme}>
            {theme === "dark" ? <Sun size={ICON.md} /> : <Moon size={ICON.md} />}
          </button>
        </Tooltip>
      </header>

      <div className="layout">
        <SearchPanel form={form} patch={patch} states={states} cities={cities} running={running}
                     open={panelOpen} onClose={() => setPanelOpen(false)} onSubmit={submit} />
        <div className={`scrim ${panelOpen ? "show" : ""}`} onClick={() => setPanelOpen(false)} aria-hidden="true" />

        <main className="main">
          {healthFailed && (
            <Banner tone="danger" icon={WifiOff} title="Can't reach the backend">
              Start it with <code>powershell -ExecutionPolicy Bypass -File backend\start.ps1</code>, then reload this page.
            </Banner>
          )}
          {keysMissing && (
            <Banner tone="warning" icon={KeyRound} title="API keys are not set">
              Add <code>OPENAI_API_KEY</code> and <code>SERPER_API_KEY</code> to <code>backend/.env</code> and restart the backend. Searches will fail until then.
            </Banner>
          )}
          {error && !live && !job?.error && (
            <Banner tone="danger" icon={CircleAlert}>{error}</Banner>
          )}

          {form.mode === "image" && <ImageSearch options={toOptions(form)} onJob={startJob} busy={running} />}
          {job
            ? <Results job={job} rf={rf} setRf={setRf} view={view} setView={setView} error={live ? error : ""}
                       onOpen={(product, s) => setSel({ product, name: s.name })} key={job.id} />
            : form.mode === "text" && <Hero onExample={(t) => { patch({ productsText: t }); setPanelOpen(true); }} />}
        </main>
      </div>

      {selected && (
        <SupplierDrawer s={selected.s} jobId={job.id} product={sel.product} done={selected.done} onClose={() => setSel(null)} />
      )}
    </>
  );
}
