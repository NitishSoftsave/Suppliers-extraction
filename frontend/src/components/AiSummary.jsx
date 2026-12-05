import { useState } from "react";
import { CircleAlert, CircleCheck, ChevronDown, ChevronUp, RotateCcw, Sparkles, Target } from "lucide-react";
import { useSummary } from "../hooks.js";
import { Button, ICON, InfoTip, Skeleton } from "./ui.jsx";

/**
 * AI Summary for one supplier: what it does, why it matched this search, highlights, and what we don't know.
 * Collapsed = overview + a two-line "Why this company?". Expanded = full text, highlights, gaps.
 * Loads lazily (`enabled`) and never blocks the results around it.
 */
export default function AiSummary({ jobId, product, name, enabled, done, defaultOpen = false }) {
  const s = useSummary({ jobId, product, name, enabled });
  const [open, setOpen] = useState(defaultOpen);
  const d = s.data;

  return (
    <section className="ai" aria-label="AI Summary" aria-busy={s.status === "loading"}>
      <div className="ai-inner">
      <div className="ai-head">
        <span className="ai-icon"><Sparkles size={ICON.md} /></span>
        <span className="ai-title">AI Summary</span>
        <InfoTip text="Written from this company's verified data and your search. It never adds facts we don't hold." />
        <span className="spacer" />
        {d && !d.generated && (
          <Button variant="ghost" size="sm" icon={RotateCcw} onClick={s.retry}>Retry AI</Button>
        )}
      </div>

      {s.status === "idle" && !done && (
        <p className="ai-note"><Sparkles size={ICON.sm} /> The summary is written once this search finishes.</p>
      )}

      {(s.status === "loading" || (s.status === "idle" && done)) && (
        <div className="ai-skel" role="status" aria-label="Generating AI summary">
          <Skeleton h={11} />
          <Skeleton h={11} w="92%" />
          <Skeleton h={11} w="64%" />
        </div>
      )}

      {s.status === "error" && (
        <div className="ai-error">
          <div className="ai-error-msg">
            <CircleAlert size={ICON.md} />
            <span>
              {s.outdated
                ? "The backend is running an older version without AI Summary. Restart it, then retry."
                : "Summary unavailable right now. The company details are unaffected."}
            </span>
          </div>
          <Button size="sm" icon={RotateCcw} onClick={s.retry}>Retry</Button>
        </div>
      )}

      {d && (
        <>
          <p className={`ai-text ${open ? "" : "ai-clamp"}`}>{d.overview}</p>
          <div className="ai-why">
            <Target size={ICON.md} />
            <div>
              <b>Why this company?</b>{" "}
              <span className={open ? "" : "ai-clamp"}>{d.why_matched}</span>
            </div>
          </div>

          {open && (
            <>
              {d.highlights.length > 0 && (
                <>
                  <div className="ai-sub">Highlights</div>
                  <ul className="ai-list">
                    {d.highlights.map((h) => <li key={h}><CircleCheck size={ICON.md} />{h}</li>)}
                  </ul>
                </>
              )}
              {d.unavailable.length > 0 && (
                <>
                  <div className="ai-sub">Not available</div>
                  <div className="ai-missing">{d.unavailable.map((u) => <span key={u} className="tag">{u}</span>)}</div>
                </>
              )}
              {!d.generated && (
                <p className="ai-note"><CircleAlert size={ICON.sm} /> Built from verified fields only; the AI writer was unavailable.</p>
              )}
            </>
          )}
          <button type="button" className="ai-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? <><ChevronUp size={ICON.md} /> Show less</> : <><ChevronDown size={ICON.md} /> Show more</>}
          </button>
        </>
      )}
      </div>
    </section>
  );
}
