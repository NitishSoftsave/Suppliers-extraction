import { useEffect, useRef, useState } from "react";
import ImageSearch from "./ImageSearch.jsx";

const API = "/api";

export default function App() {
  const [productsText, setProductsText] = useState("Sheet metal parts\nHeavy fabrication\nHeavy machining");
  const [states, setStates] = useState([]);
  const [selStates, setSelStates] = useState([]);
  const [cities, setCities] = useState([]);
  const [cityInput, setCityInput] = useState("");
  const [knownCities, setKnownCities] = useState([]);
  const [limit, setLimit] = useState(10);
  const [includeTraders, setIncludeTraders] = useState(false);
  const [useAi, setUseAi] = useState(true);
  const [verifiedOnly, setVerifiedOnly] = useState(true);
  const [view, setView] = useState("simple");
  const [mode, setMode] = useState("text"); // "text" | "image"
  const [job, setJob] = useState(null);
  const [error, setError] = useState("");
  const timer = useRef(null);

  useEffect(() => {
    fetch(`${API}/states`).then((r) => r.json()).then(setStates).catch(() => {});
    fetch(`${API}/cities`).then((r) => r.json()).then(setKnownCities).catch(() => {});
    return () => clearInterval(timer.current);
  }, []);

  const running = job && (job.status === "queued" || job.status === "running");

  function addCity(raw) {
    const names = raw.split(",").map((c) => c.trim()).filter(Boolean);
    setCities((cur) => [...cur, ...names.filter((n) => !cur.some((c) => c.toLowerCase() === n.toLowerCase()))]);
    setCityInput("");
  }

  const options = {
    states: selStates, cities: cityInput.trim() ? [...cities, cityInput.trim()] : cities, limit: Number(limit), include_traders: includeTraders,
    use_ai_knowledge: useAi, verified_only: verifiedOnly,
  };

  function track(j) {
    setJob(j);
    clearInterval(timer.current);
    timer.current = setInterval(async () => {
      const res = await fetch(`${API}/searches/${j.id}`);
      const data = await res.json();
      setJob(data);
      if (data.status === "completed" || data.status === "failed") clearInterval(timer.current);
    }, 2000);
  }

  async function submit(e) {
    e.preventDefault();
    if (mode !== "text") return; // photo mode starts only via the reviewer's Confirm button
    setError("");
    const products = productsText.split(/\n/).map((p) => p.trim()).filter(Boolean);
    if (!products.length) return setError("Enter at least one product.");
    try {
      const r = await fetch(`${API}/searches`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ products, ...options }),
      });
      if (!r.ok) throw new Error(await r.text());
      track(await r.json());
    } catch (err) {
      setError(String(err.message || err));
    }
  }

  return (
    <div className="container">
      <h1>Supplier Finder</h1>
      <form onSubmit={submit} className="card">
        <div className="viewtoggle modetoggle">
          Search by:{" "}
          <button type="button" className={mode === "text" ? "on" : ""} onClick={() => setMode("text")}>Product name</button>
          <button type="button" className={mode === "image" ? "on" : ""} onClick={() => setMode("image")}>Photo</button>
        </div>
        {mode === "text" ? (
          <label>
            Products (one per line). You can add a location: “Steel metal sheets in Karnataka or Maharashtra”, “Forgings in Pune”
            <textarea rows={4} value={productsText} onChange={(e) => setProductsText(e.target.value)} />
          </label>
        ) : (
          <ImageSearch options={options} onJob={track} busy={running} />
        )}
        <div className="row">
          <label>
            States (any of)
            <select value="" onChange={(e) => e.target.value && setSelStates([...selStates, e.target.value])}>
              <option value="">{selStates.length ? "+ add state" : "All India"}</option>
              {states.filter((s) => !selStates.includes(s)).map((s) => <option key={s}>{s}</option>)}
            </select>
          </label>
          <label>
            Cities (any of)
            <input list="known-cities" value={cityInput} placeholder="type a city, press Enter"
                   onChange={(e) => {
                     const v = e.target.value;
                     if (v.endsWith(",")) addCity(v); else setCityInput(v);
                   }}
                   onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (cityInput.trim()) addCity(cityInput); } }}
                   onBlur={() => cityInput.trim() && addCity(cityInput)} />
            <datalist id="known-cities">{knownCities.map((c) => <option key={c} value={c} />)}</datalist>
          </label>
          <label>
            Suppliers per product (max 50)
            <input type="number" min={1} max={50} value={limit} onChange={(e) => setLimit(e.target.value)} />
          </label>
          <label className="check">
            <input type="checkbox" checked={includeTraders} onChange={(e) => setIncludeTraders(e.target.checked)} />
            Include traders / dealers
          </label>
          <label className="check" title="Ask AI for known manufacturers; each is verified on Google and its own website">
            <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} />
            Use AI knowledge (verified)
          </label>
          <label className="check" title="Only companies whose own website shows they make this product">
            <input type="checkbox" checked={verifiedOnly} onChange={(e) => setVerifiedOnly(e.target.checked)} />
            Website-verified only
          </label>
          {mode === "text" && <button disabled={running}>{running ? "Searching…" : "Find suppliers"}</button>}
          {mode === "image" && running && <span className="muted">Searching…</span>}
        </div>
        {(selStates.length > 0 || cities.length > 0) && (
          <div className="chips">
            Location:{" "}
            {selStates.map((s) => (
              <span key={s} className="loc-chip">{s} <button type="button" onClick={() => setSelStates(selStates.filter((x) => x !== s))}>×</button></span>
            ))}
            {cities.map((c) => (
              <span key={c} className="loc-chip city">{c} <button type="button" onClick={() => setCities(cities.filter((x) => x !== c))}>×</button></span>
            ))}
            <span className="muted small"> · any of these; a city inside a chosen state searches only that city. A location typed with a product overrides this.</span>
          </div>
        )}
        {error && <p className="error">{error}</p>}
      </form>

      {job && (
        <>
          <p className="status">
            Status: <b>{job.status}</b>
            {job.error && <span className="error"> — {job.error}</span>}
            <span className="viewtoggle">
              View:{" "}
              <button type="button" className={view === "simple" ? "on" : ""} onClick={() => setView("simple")}>Simple list</button>
              <button type="button" className={view === "detailed" ? "on" : ""} onClick={() => setView("detailed")}>Detailed</button>
            </span>
          </p>
          {job.results.map((r) =>
            view === "simple" ? <SimpleList key={r.product} result={r} /> : <ProductTable key={r.product} result={r} />
          )}
          {job.log.length > 0 && (
            <details>
              <summary>Activity log</summary>
              <pre>{job.log.join("\n")}</pre>
            </details>
          )}
        </>
      )}
    </div>
  );
}

function SimpleList({ result }) {
  return (
    <div className="card">
      <h2>
        {result.product}{result.location && <span className="loc-chip city">📍 {result.location}</span>} <small>({result.suppliers.length}{result.done ? "" : ", searching…"})</small>
      </h2>
      {result.suppliers.length === 0 ? (
        <p className="muted">{result.done ? "No verified suppliers found." : "Waiting for results…"}</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>#</th><th>Company name</th><th>Phone</th><th>Email</th><th>Location</th><th>Website</th><th>Verified</th></tr>
            </thead>
            <tbody>
              {result.suppliers.map((s, i) => (
                <tr key={i}>
                  <td>{i + 1}</td>
                  <td><b>{s.name}</b></td>
                  <td>{s.phone || "—"}</td>
                  <td>{s.email || "—"}</td>
                  <td>{[s.city, s.state].filter(Boolean).join(", ") || "—"}</td>
                  <td>{s.website ? <a href={s.website} target="_blank" rel="noreferrer">{s.website.replace(/^https?:\/\/(www\.)?/, "")}</a> : "—"}</td>
                  <td>
                    <span className={`capbadge ${s.capability}`}>{s.capability === "confirmed" ? "Makes it" : s.capability === "likely" ? "Likely" : "Unverified"}</span>
                    {s.contact_source && <div className="small muted">contacts: {s.contact_source}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ProductTable({ result }) {
  return (
    <div className="card">
      <h2>
        {result.product}{result.location && <span className="loc-chip city">📍 {result.location}</span>} <small>({result.suppliers.length}{result.done ? "" : ", searching…"})</small>
      </h2>
      {result.search_terms?.length > 0 && (
        <p className="muted terms">Searched as: {result.search_terms.join(" · ")}</p>
      )}
      {result.suppliers.length === 0 ? (
        <p className="muted">{result.done ? "No suppliers found." : "Waiting for results…"}</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>#</th><th>Score</th><th>Supplier</th><th>Can make &amp; deliver?</th><th>Phone</th><th>Email</th><th>Location</th><th>GSTIN</th><th>Signals</th><th>Website / sources</th></tr>
            </thead>
            <tbody>
              {result.suppliers.map((s, i) => (
                <tr key={i}>
                  <td>{i + 1}</td>
                  <td><span className={`score ${s.score >= 70 ? "hi" : s.score >= 45 ? "mid" : "lo"}`}>{s.score}</span></td>
                  <td>
                    <b>{s.name}</b>
                    {s.capabilities && <div className="muted small">{s.capabilities}</div>}
                  </td>
                  <td className="cap">
                    <span className={`capbadge ${s.capability}`}>
                      {{ confirmed: "Confirmed", likely: "Likely", unverified: "Unverified", no: "No" }[s.capability]}
                    </span>
                    {s.capability_evidence && <div className="small evidence">“{s.capability_evidence}”</div>}
                    {s.capacity && <div className="small"><b>Capacity:</b> {s.capacity}</div>}
                    {s.processes?.length > 0 && <div className="small"><b>In-house:</b> {s.processes.join(", ")}</div>}
                    {s.materials?.length > 0 && <div className="small"><b>Materials:</b> {s.materials.join(", ")}</div>}
                    {s.delivery && <div className="small"><b>Delivery:</b> {s.delivery}</div>}
                    {s.custom_orders && <div className="small">Makes to customer drawing</div>}
                  </td>
                  <td>{s.phone || "—"}</td>
                  <td>{s.email || "—"}</td>
                  <td>{[s.city, s.state].filter(Boolean).join(", ") || s.address || "—"}</td>
                  <td className="mono">{s.gstin ? <>{s.gstin}{s.gst_valid ? " ✓" : " ⚠"}</> : "—"}</td>
                  <td>{s.flags.map((f) => <span key={f} className="flag">{f}</span>)}</td>
                  <td>
                    {s.website ? <a href={s.website} target="_blank" rel="noreferrer">{s.website.replace(/^https?:\/\/(www\.)?/, "")}</a> : "—"}
                    <div className="small">
                      {s.sources.filter((u) => u && u !== s.website && u.startsWith("http")).slice(0, 3).map((u, k) => (
                        <a key={k} href={u} target="_blank" rel="noreferrer" className="src">src{k + 1}</a>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
