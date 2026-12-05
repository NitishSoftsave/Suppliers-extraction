import { useEffect, useRef, useState } from "react";
import { Calendar, ExternalLink, MapPin, PanelRightOpen } from "lucide-react";
import AiSummary from "./AiSummary.jsx";
import { Avatar, CapabilityBadge, Contact, EvidenceQuote, ScoreBadge, TypeBadge } from "./SupplierBits.jsx";
import { Button, ICON, Tooltip } from "./ui.jsx";
import { locationOf } from "../lib.js";

/** True once the element has scrolled near the viewport (stays true). Drives lazy AI Summary loading. */
function useSeen(rootMargin = "300px") {
  const ref = useRef(null);
  const [seen, setSeen] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (seen || !ref.current) return undefined;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect(); } }, { rootMargin });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [seen, rootMargin]);
  return [ref, seen];
}

export default function SupplierCard({ s, rank, jobId, product, done, onOpen }) {
  const [ref, seen] = useSeen();
  const loc = locationOf(s) || s.address;
  const tags = [...(s.processes || []), ...(s.materials || [])].slice(0, 5);
  const extra = (s.processes?.length || 0) + (s.materials?.length || 0) - tags.length;

  return (
    <article className="card" ref={ref} data-cap={s.capability} style={{ "--i": Math.min(rank - 1, 8) }}>
      <div className="card-head">
        <Avatar name={s.name} />
        <div className="card-title">
          <button type="button" className="card-name" onClick={() => onOpen(s)}>{s.name}</button>
          <div className="card-badges">
            <CapabilityBadge value={s.capability} />
            <TypeBadge value={s.business_type} />
            <span className="rank-tag" aria-label={`Rank ${rank}`}>#{rank}</span>
          </div>
        </div>
        <ScoreBadge score={s.score} />
      </div>

      <div className="meta-row">
        <span className="meta-item"><MapPin size={ICON.md} />{loc || <span className="muted">Location not available</span>}</span>
        {s.established_year && <span className="meta-item"><Calendar size={ICON.md} />Since {s.established_year}</span>}
      </div>

      <div className="contact-grid">
        <Contact kind="phone" value={s.phone} />
        <Contact kind="email" value={s.email} />
        <Contact kind="website" value={s.website} />
      </div>
      {s.contact_source && (s.phone || s.email) && <span className="src-note">Contacts from: {s.contact_source}</span>}

      {s.capability_evidence && <EvidenceQuote text={s.capability_evidence} capability={s.capability} />}
      {tags.length > 0 && (
        <div className="tags">
          {tags.map((t) => <span key={t} className="tag" title={t}>{t}</span>)}
          {extra > 0 && <span className="tag">+{extra}</span>}
        </div>
      )}

      <AiSummary jobId={jobId} product={product} name={s.name} enabled={done && seen} done={done} />

      <div className="card-foot">
        <Button variant="primary" size="sm" icon={PanelRightOpen} onClick={() => onOpen(s)}>View details</Button>
        {s.website && (
          <Tooltip text="Open the company website in a new tab">
            <a className="btn btn-secondary btn-sm" href={s.website} target="_blank" rel="noreferrer"><ExternalLink size={ICON.md} />Website</a>
          </Tooltip>
        )}
      </div>
    </article>
  );
}
