import { useCallback, useEffect, useState } from "react";
import { ApiError, api } from "./api.js";

export function useDebounce(value, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** useState that survives a page refresh (localStorage). Missing keys fall back to `initial`. */
export function usePersistentState(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw == null) return initial;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? { ...initial, ...parsed } : parsed;
    } catch { return initial; }
  });
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full / disabled */ }
  }, [key, value]);
  return [value, setValue];
}

/** One-off lookups (states, cities, health). Failures leave the empty default in place. */
export function useApiOnce(path, initial) {
  const [data, setData] = useState(initial);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    api.get(path).then((d) => alive && setData(d)).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [path]);
  return [data, failed];
}

/** Poll a running job. Sequential timeouts (no overlapping requests), back-off on errors, stops when done. */
export function useJobPolling(job, setJob, onError) {
  const id = job?.id;
  const live = job && (job.status === "queued" || job.status === "running");
  useEffect(() => {
    if (!live) return undefined;
    let stop = false;
    let timer;
    let fails = 0;
    const tick = async () => {
      try {
        const data = await api.get(`/searches/${id}`);
        if (stop) return;
        fails = 0;
        setJob(data);
        if (data.status === "completed" || data.status === "failed") return;
      } catch (e) {
        if (stop) return;
        fails += 1;
        if (e.status === 404 || fails >= 5) { onError(e.status === 404 ? "This search is no longer on the server (it may have restarted). Run it again." : e.message); return; }
      }
      timer = setTimeout(tick, 2000 * Math.min(1 + fails, 4));
    };
    timer = setTimeout(tick, 2000);
    return () => { stop = true; clearTimeout(timer); };
  }, [id, live, setJob, onError]);
}

/* ---------- AI Summary loading ---------- */
const summaryCache = new Map(); // key -> SupplierSummary (finished, this browser session)
const summaryPending = new Map(); // key -> Promise (de-duplicates card + drawer asking at once)
const queue = [];
let running = 0;
const MAX_PARALLEL = 3; // never flood the backend when many cards scroll into view

function pump() {
  while (running < MAX_PARALLEL && queue.length) {
    const job = queue.shift();
    running += 1;
    job().finally(() => { running -= 1; pump(); });
  }
}
function enqueue(fn) {
  return new Promise((resolve, reject) => {
    queue.push(() => fn().then(resolve, reject));
    pump();
  });
}

const summaryKey = (jobId, product, name) => `${jobId}|${product}|${name}`;
// Set when the server answers "Not Found" for the summary route (backend older than this page): stop asking for
// every card (that is dozens of failing requests) until the user presses Retry.
let backendOutdated = false;

/**
 * AI Summary for one supplier. Only fetches while `enabled` (card visible / drawer open and the
 * product's search finished), so it never blocks or competes with the main results.
 */
export function useSummary({ jobId, product, name, enabled }) {
  const key = summaryKey(jobId, product, name);
  const [state, setState] = useState(() =>
    summaryCache.has(key) ? { status: "ready", data: summaryCache.get(key) } : { status: "idle" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return undefined;
    if (summaryCache.has(key)) { setState({ status: "ready", data: summaryCache.get(key) }); return undefined; }
    let alive = true;
    if (backendOutdated) { setState({ status: "error", message: "Not Found", outdated: true }); return undefined; }
    setState({ status: "loading" });
    let p = summaryPending.get(key);
    if (!p) {
      p = enqueue(() => {
        if (backendOutdated) return Promise.reject(new ApiError("Not Found", 404));
        return api.post(`/searches/${jobId}/summary`, { product, supplier: name });
      });
      summaryPending.set(key, p);
      p.then((d) => summaryCache.set(key, d)).catch(() => {}).finally(() => summaryPending.delete(key));
    }
    p.then((data) => alive && setState({ status: "ready", data }))
      .catch((e) => {
        const outdated = e.status === 404 && /^not found$/i.test(e.message); // route missing = backend older than this page
        if (outdated) backendOutdated = true;
        if (alive) setState({ status: "error", message: e.message, outdated });
      });
    return () => { alive = false; };
  }, [key, enabled, attempt, jobId, product, name]);

  const retry = useCallback(() => { backendOutdated = false; summaryCache.delete(key); setAttempt((n) => n + 1); }, [key]);
  return { ...state, retry };
}

/** Light / dark theme. First visit follows the OS; the choice is remembered. Sets data-theme on <html>. */
export function useTheme() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || "light");
  const toggle = useCallback(() => setTheme((t) => (t === "dark" ? "light" : "dark")), []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("sf.theme", theme); } catch { /* storage disabled */ }
  }, [theme]);
  return [theme, toggle];
}
