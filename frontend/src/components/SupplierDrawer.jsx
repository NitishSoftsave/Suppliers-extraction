import { useEffect, useRef } from "react";
import {
  Award, Building2, Calendar, ExternalLink, Factory, Hash, Layers, Link2, MapPin, Package, Phone, Ruler, ShieldCheck,
  Star, Target, TriangleAlert, Truck, Wrench, X,
} from "lucide-react";
import AiSummary from "./AiSummary.jsx";
import { CapabilityBadge, Contact, ScoreBadge, TypeBadge } from "./SupplierBits.jsx";
import { Badge, Button, ICON, IconButton } from "./ui.jsx";
import { hostOf, locationOf } from "../lib.js";

/** A label/value row that renders nothing when there is no value (we never show fake or empty fields). */
function Row({ icon: Icon, label, children, list }) {
  const isList = list !== undefined;
  if (isList ? !list?.length : children == null || children === false || children === "") return null;
  return (
    <>
      <dt>{Icon && <Icon size={ICON.sm} />}{label}</dt>
      <dd>{isList ? <div className="tags">{list.map((t) => <span key={t} className="tag">{t}</span>)}</div> : children}</dd>
    </>
  );
}

function Section({ icon: Icon, title, children, empty }) {
  if (empty) return null;
  return <section className="dsec"><h3><Icon size={ICON.md} />{title}</h3>{children}</section>;
}

/** Slide-over with everything we know about one supplier, grouped. Esc or the scrim closes it. */
export default function SupplierDrawer({ s, jobId, product, done, onClose }) {
  const closeRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose; // effect below must run once per open, not on every parent render

  useEffect(() => {
    const prev = document.activeElement;
    closeRef.current?.querySelector("button")?.focus({ preventScroll: true });
    const onKey = (e) => { if (e.key === "Escape") onCloseRef.current(); };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      prev?.focus?.({ preventScroll: true });
    };
  }, []);

  const loc = locationOf(s);
  const otherSources = (s.sources || []).filter((u) => u && u !== s.website && u.startsWith("http"));
  const hasMatch = s.capability_evidence || s.capacity || s.delivery || s.custom_orders != null ||
    s.products_made?.length || s.processes?.length || s.materials?.length || s.industries?.length;

  return (
    <>
      <div className="drawer-scrim" onClick={onClose} aria-hidden="true" />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={`${s.name} details`}>
        <header className="drawer-head">
          <div className="grow">
            <h2>{s.name}</h2>
            <div className="card-badges">
              <CapabilityBadge value={s.capability} />
              <TypeBadge value={s.business_type} />
              <ScoreBadge score={s.score} />
            </div>
            <div className="drawer-actions">
              {s.website && <a className="btn btn-primary btn-sm" href={s.website} target="_blank" rel="noreferrer"><ExternalLink size={ICON.md} />Visit website</a>}
              {s.phone && <a className="btn btn-secondary btn-sm" href={`tel:${s.phone.replace(/[^\d+]/g, "")}`}><Phone size={ICON.md} />Call</a>}
            </div>
          </div>
          <span ref={closeRef}><IconButton icon={X} label="Close (Esc)" side="bottom" onClick={onClose} /></span>
        </header>

        <div className="drawer-body">
          <AiSummary jobId={jobId} product={product} name={s.name} enabled={done} defaultOpen />

          <Section icon={Building2} title="Company overview">
            <dl className="dgrid">
              <Row icon={Factory} label="Business type">{s.business_type !== "unknown" ? <TypeBadge value={s.business_type} /> : null}</Row>
              <Row icon={MapPin} label="Location">{loc}</Row>
              <Row icon={MapPin} label="Address">{s.address}</Row>
              <Row icon={Calendar} label="Established">{s.established_year}</Row>
              <Row icon={Package} label="What they make">{s.capabilities}</Row>
              <Row icon={Layers} label="Industries served" list={s.industries} />
            </dl>
          </Section>

          <Section icon={Target} title="Match for this search" empty={!hasMatch}>
            {s.capability_evidence && <div className="evidence"><q>{s.capability_evidence}</q></div>}
            <dl className="dgrid">
              <Row icon={Package} label="Products made" list={s.products_made} />
              <Row icon={Wrench} label="In-house processes" list={s.processes} />
              <Row icon={Layers} label="Materials" list={s.materials} />
              <Row icon={Ruler} label="Capacity">{s.capacity}</Row>
              <Row icon={Truck} label="Delivery">{s.delivery}</Row>
              <Row icon={Factory} label="Custom orders">{s.custom_orders == null ? null : s.custom_orders ? "Makes to customer drawing / spec" : "Not stated"}</Row>
            </dl>
          </Section>

          <Section icon={Phone} title="Contact">
            <div className="contact-grid" style={{ gridTemplateColumns: "1fr" }}>
              <Contact kind="phone" value={s.phone} />
              <Contact kind="email" value={s.email} />
              <Contact kind="website" value={s.website} />
            </div>
            {s.contact_source && <span className="src-note">Contacts verified from: {s.contact_source}</span>}
          </Section>

          <Section icon={ShieldCheck} title="Compliance & reliability">
            <dl className="dgrid">
              <Row icon={Hash} label="GSTIN">
                {s.gstin && <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span className="mono">{s.gstin}</span>
                  {s.gst_valid ? <Badge tone="success" icon={ShieldCheck}>Valid</Badge> : <Badge tone="warning" icon={TriangleAlert}>Not fully validated</Badge>}
                </span>}
              </Row>
              <Row icon={Award} label="Certifications" list={s.certifications} />
              <Row icon={Star} label="Google rating">{s.rating ? `${s.rating} ★${s.reviews ? ` (${s.reviews} reviews)` : ""}` : null}</Row>
              <Row icon={ShieldCheck} label="Signals">{s.flags?.length ? <div className="flag-list">{s.flags.map((f) => <span key={f} className="flag">{f}</span>)}</div> : null}</Row>
            </dl>
          </Section>

          <Section icon={Link2} title="Sources" empty={!otherSources.length && !s.website}>
            <ul className="src-list">
              {s.website && <li><a href={s.website} target="_blank" rel="noreferrer"><ExternalLink size={ICON.sm} />{hostOf(s.website)} <span className="muted">(own website)</span></a></li>}
              {otherSources.slice(0, 6).map((u) => <li key={u}><a href={u} target="_blank" rel="noreferrer" title={u}><Link2 size={ICON.sm} />{hostOf(u)}</a></li>)}
            </ul>
          </Section>
        </div>
      </aside>
    </>
  );
}
