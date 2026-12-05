/** Pure helpers: labels, formatting and client-side result filtering. No React in here. */

export const hostOf = (url) => (url || "").replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
/** "+91 98765 43210; 044 2652 3364" -> ["+91 98765 43210", "044 2652 3364"]. Display only: the stored value is never changed. */
export const splitPhones = (v) => (v || "").split(/\s*(?:[;/|\n]|,\s)\s*/).map((x) => x.trim()).filter(Boolean);
/** Textarea -> product list: one per non-empty line, repeats (any capitalisation) dropped. Used for the count and the search. */
export function parseProducts(text) {
  const seen = new Set();
  return (text || "").split("\n").map((p) => p.trim()).filter((p) => {
    const k = p.toLowerCase();
    if (!p || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
export const locationOf = (s) => [s.city, s.state].filter(Boolean).join(", ");

/** Capability verdict -> label, colour tone and the plain-English meaning shown in tooltips. */
export const CAPABILITY = {
  confirmed: { label: "Confirmed", tone: "success", tip: "Their own website shows they make this product in-house." },
  likely: { label: "Likely", tone: "warning", tip: "They make closely related products, but this exact product isn't stated on their website." },
  unverified: { label: "Unverified", tone: "neutral", tip: "We couldn't confirm what they make from their own website." },
  no: { label: "Not a match", tone: "danger", tip: "Their website shows they don't make this product." },
};

export const BUSINESS = {
  manufacturer: "Manufacturer",
  job_work: "Job-work / service",
  trader: "Trader / dealer",
  unknown: "Type not stated",
};

export const scoreTier = (n) => (n >= 70 ? "hi" : n >= 45 ? "mid" : "lo");
export const SCORE_TIP = "Reliability score (0-100): capability proof, GSTIN, certifications, contacts, delivery details and more.";

export const SORTS = [
  { value: "best", label: "Best match", hint: "Strongest capability proof first" },
  { value: "score", label: "Highest score", hint: "Reliability score, high to low" },
  { value: "name", label: "Name A-Z", hint: "Alphabetical by company" },
];

export const DEFAULT_FORM = {
  mode: "text",
  productsText: "Sheet metal parts\nHeavy fabrication\nHeavy machining",
  states: [],
  cities: [],
  limit: 10,
  includeTraders: false,
  useAi: true,
  verifiedOnly: true,
};

export const DEFAULT_RF = { text: "", cap: "all", states: [], types: [], sort: "best" };

export function activeResultFilters(rf) {
  return (rf.text.trim() ? 1 : 0) + (rf.cap !== "all" ? 1 : 0) + rf.states.length + rf.types.length;
}

const haystack = (s) =>
  [s.name, s.capabilities, s.city, s.state, s.address, ...(s.products_made || []), ...(s.processes || []),
   ...(s.materials || []), ...(s.industries || [])].filter(Boolean).join(" ").toLowerCase();

/** Client-side filtering + sorting of one product's suppliers. Never touches the API. */
export function applyResultFilters(suppliers, rf) {
  const q = rf.text.trim().toLowerCase();
  let out = suppliers.filter((s) => {
    if (q && !q.split(/\s+/).every((w) => haystack(s).includes(w))) return false;
    if (rf.cap !== "all" && s.capability !== rf.cap) return false;
    if (rf.states.length && !rf.states.includes(s.state)) return false;
    if (rf.types.length && !rf.types.includes(s.business_type)) return false;
    return true;
  });
  if (rf.sort === "score") out = [...out].sort((a, b) => b.score - a.score);
  if (rf.sort === "name") out = [...out].sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

/** The form -> the options block the API expects (same field names as before the redesign). */
export function toOptions(form) {
  const limit = Math.min(50, Math.max(1, Number(form.limit) || 10));
  return {
    states: form.states, cities: form.cities, limit, include_traders: form.includeTraders,
    use_ai_knowledge: form.useAi, verified_only: form.verifiedOnly,
  };
}

/** Non-default search options, for the "active filters" chips and the count badge. */
export function activeSearchFilters(form) {
  const out = [];
  form.states.forEach((v) => out.push({ key: `s:${v}`, label: v, kind: "state", value: v }));
  form.cities.forEach((v) => out.push({ key: `c:${v}`, label: v, kind: "city", value: v }));
  if (Number(form.limit) !== 10) out.push({ key: "limit", label: `${form.limit} per product`, kind: "limit" });
  if (form.includeTraders) out.push({ key: "traders", label: "Including traders", kind: "traders" });
  if (!form.useAi) out.push({ key: "ai", label: "AI knowledge off", kind: "ai" });
  if (!form.verifiedOnly) out.push({ key: "verified", label: "Unverified allowed", kind: "verified" });
  return out;
}
