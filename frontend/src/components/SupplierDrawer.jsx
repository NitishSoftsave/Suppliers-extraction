import { useEffect, useRef, useState } from "react";
import {
  Award, Building2, Calendar, ExternalLink, Factory, Hash, Layers, Link2, Mail, MapPin, Package, Phone, Ruler,
  ShieldCheck, Star, Target, TriangleAlert, Truck, Wrench, X,
} from "lucide-react";
import AiSummary from "./AiSummary.jsx";
import { Avatar, CapabilityBadge, Contact, EvidenceQuote, ScoreBadge, TypeBadge } from "./SupplierBits.jsx";
import { Badge, IconButton, ICON } from "./ui.jsx";
import { hostOf, locationOf } from "../lib.js";

/** Label/value row; renders nothing when there is no value (we never show fake or empty fields). */
function Fact({ icon: Icon, label, children }) {
  if (children == null || children === false || children === "") return null;
  return (
    <div className="fact">
      <dt>{Icon && <Icon size={ICON.md} />}{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Titled group of tags; renders nothing when empty. */
function TagGroup({ icon: Icon, title, items }) {
  if (!items?.length) return null;
  return (
    <div className="tgroup">
      <h4><Icon size={ICON.md} />{title}<span className="count">{items.length}</span></h4>
      <div className="tags">{items.map((t) => <span key={t} className="tag">{t}</span>)}</div>
    </div>
  );
}

/** Small highlighted figure (established year, rating, ...). */
function Stat({ icon: Icon, label, value, sub, tone }) {
  return (
    <div className={`stat ${tone || ""}`}>
      <span className="stat-ico"><Icon size={ICON.md} /></span>
      <div>
        <div className="stat-label">{label}</div>
        <div className="stat-value">{value}</div>
        {sub && <div className="stat-sub">{sub}</div>}
      </div>
    </div>
  );
}

/** Slide-over with everything we know about one supplier, split into tabs. Esc or the scrim closes it. */
export default function SupplierDrawer({ s, jobId, product, done, onClose }) {
  const asideRef = useRef(null);
  const bodyRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose; // effect below must run once per open, not on every parent render
  const [tab, setTab] = useState("overview");

  useEffect(() => {
    const prev = document.activeElement;
    asideRef.current?.focus({ preventScroll: true }); // the dialog itself, so no tooltip pops open on the close button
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

  const pick = (id) => {
    setTab(id);
    bodyRef.current?.scrollTo({ top: 0 });
    // Small / short screens: the whole drawer scrolls (sticky tabs), so bring the new tab's content back under the tab bar.
    const a = asideRef.current, tabsEl = a?.querySelector(".dtabs");
    if (a && tabsEl && a.scrollTop > tabsEl.offsetTop) a.scrollTo({ top: tabsEl.offsetTop });
  };

  const loc = locationOf(s);
  const ownHost = s.website ? hostOf(s.website) : null;
  const seenHosts = new Set();
  const otherSources = (s.sources || []).filter((u) => {
    if (!u || !u.startsWith("http") || u === s.website) return false;
    const key = hostOf(u) + (u.includes("maps.google") ? "/maps" : "");
    if (hostOf(u) === ownHost || seenHosts.has(key)) return false; // same site twice adds nothing
    seenHosts.add(key);
    return true;
  });
  const sourceLabel = (u) => (u.includes("maps.google") ? "Google Maps listing" : hostOf(u));
  const hasMatch = s.capability_evidence || s.capacity || s.delivery || s.custom_orders != null ||
    s.products_made?.length || s.processes?.length || s.materials?.length || s.industries?.length;
  const hasCompliance = s.gstin || s.certifications?.length || s.rating || s.flags?.length;

  const tabs = [
    { id: "overview", label: "Overview", icon: Building2 },
    hasMatch && { id: "match", label: "Capabilities", icon: Target },
    { id: "contact", label: "Contact", icon: Phone },
    hasCompliance && { id: "trust", label: "Compliance", icon: ShieldCheck },
  ].filter(Boolean);

  const onTabKey = (e) => {
    const i = tabs.findIndex((t) => t.id === tab);
    const next = e.key === "ArrowRight" ? tabs[(i + 1) % tabs.length] : e.key === "ArrowLeft" ? tabs[(i - 1 + tabs.length) % tabs.length] : null;
    if (!next) return;
    e.preventDefault();
    pick(next.id);
    requestAnimationFrame(() => document.getElementById(`dtab-${next.id}`)?.focus());
  };

  const stats = [
    s.established_year && { icon: Calendar, label: "Established", value: s.established_year,
      sub: Number.isFinite(+s.established_year) ? `${new Date().getFullYear() - s.established_year} years in business` : null },
    s.rating && { icon: Star, label: "Google rating", value: `${s.rating} ★`, sub: s.reviews ? `${s.reviews} reviews` : null },
    s.gstin && { icon: ShieldCheck, label: "GSTIN", value: s.gst_valid ? "Valid" : "Unvalidated", tone: s.gst_valid ? "good" : "warn" },
    s.certifications?.length && { icon: Award, label: "Certifications", value: s.certifications.length, sub: s.certifications.slice(0, 2).join(", ") },
  ].filter(Boolean).slice(0, 4);

  return (
    <>
      <div className="drawer-scrim" onClick={onClose} aria-hidden="true" />
      <aside className="drawer" ref={asideRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`${s.name} details`}>
        <header className="drawer-head">
          <div className="dh-top">
            <Avatar name={s.name} size="lg" />
            <div className="grow">
              <h2>{s.name}</h2>
              <div className="dh-sub">
                {loc && <span><MapPin size={ICON.md} />{loc}</span>}
                {s.website && <span><Link2 size={ICON.md} />{hostOf(s.website)}</span>}
              </div>
              <div className="card-badges">
                <CapabilityBadge value={s.capability} />
                <TypeBadge value={s.business_type} />
              </div>
            </div>
            <ScoreBadge score={s.score} size="lg" />
            <span className="dh-close"><IconButton icon={X} label="Close (Esc)" side="bottom" onClick={onClose} /></span>
          </div>
          <div className="drawer-actions">
            {s.website && <a className="btn btn-primary btn-sm" href={s.website} target="_blank" rel="noreferrer"><ExternalLink size={ICON.md} />Visit website</a>}
            {s.phone && <a className="btn btn-secondary btn-sm" href={`tel:${s.phone.replace(/[^\d+]/g, "")}`}><Phone size={ICON.md} />Call</a>}
            {s.email && <a className="btn btn-secondary btn-sm" href={`mailto:${s.email}`}><Mail size={ICON.md} />Email</a>}
          </div>
          {stats.length > 0 && (
            <div className="stats" style={{ "--n": stats.length }}>
              {stats.map((x) => <Stat key={x.label} {...x} />)}
            </div>
          )}
        </header>

        <div className="dtabs" role="tablist" aria-label="Company details" onKeyDown={onTabKey}>
          {tabs.map((t) => (
            <button key={t.id} id={`dtab-${t.id}`} type="button" role="tab" aria-selected={tab === t.id} aria-controls="dpanel"
                    tabIndex={tab === t.id ? 0 : -1} className={`dtab ${tab === t.id ? "on" : ""}`} onClick={() => pick(t.id)}>
              <t.icon size={ICON.md} />{t.label}
            </button>
          ))}
        </div>

        <div className="drawer-body" ref={bodyRef} id="dpanel" role="tabpanel" aria-labelledby={`dtab-${tab}`}>
          {tab === "overview" && (
            <>
              <AiSummary jobId={jobId} product={product} name={s.name} enabled={done} done={done} defaultOpen />
              <section className="dsec">
                <h3>About the company</h3>
                <dl className="facts">
                  <Fact icon={Factory} label="Business type">{s.business_type !== "unknown" ? <TypeBadge value={s.business_type} /> : null}</Fact>
                  <Fact icon={MapPin} label="Location">{loc}</Fact>
                  <Fact icon={MapPin} label="Address">{s.address}</Fact>
                  <Fact icon={Calendar} label="Established">{s.established_year}</Fact>
                  <Fact icon={Package} label="What they make">{s.capabilities}</Fact>
                </dl>
              </section>
            </>
          )}

          {tab === "match" && (
            <>
              {s.capability_evidence && <EvidenceQuote text={s.capability_evidence} capability={s.capability} full />}
              {(s.capacity || s.delivery || s.custom_orders != null) && (
                <div className="minis">
                  {s.capacity && <Stat icon={Ruler} label="Capacity" value={s.capacity} />}
                  {s.delivery && <Stat icon={Truck} label="Delivery" value={s.delivery} />}
                  {s.custom_orders != null && <Stat icon={Factory} label="Custom orders" value={s.custom_orders ? "Makes to your drawing / spec" : "Not stated"} />}
                </div>
              )}
              {(s.products_made?.length || s.processes?.length || s.materials?.length || s.industries?.length) > 0 && (
                <section className="dsec">
                  <TagGroup icon={Package} title="Products made" items={s.products_made} />
                  <TagGroup icon={Wrench} title="In-house processes" items={s.processes} />
                  <TagGroup icon={Layers} title="Materials" items={s.materials} />
                  <TagGroup icon={Building2} title="Industries served" items={s.industries} />
                </section>
              )}
            </>
          )}

          {tab === "contact" && (
            <>
              <section className="dsec">
                <h3>Get in touch</h3>
                <div className="contact-stack">
                  <Contact detailed kind="phone" value={s.phone} />
                  <Contact detailed kind="email" value={s.email} />
                  <Contact detailed kind="website" value={s.website} />
                </div>
                {s.contact_source && <p className="src-note"><ShieldCheck size={ICON.sm} />Contacts verified from: {s.contact_source}</p>}
              </section>
              {(otherSources.length > 0 || s.website) && (
                <section className="dsec">
                  <h3>Sources</h3>
                  <ul className="src-list">
                    {s.website && <li><a href={s.website} target="_blank" rel="noreferrer"><ExternalLink size={ICON.sm} />{hostOf(s.website)} <span className="muted">(own website)</span></a></li>}
                    {otherSources.slice(0, 6).map((u) => <li key={u}><a href={u} target="_blank" rel="noreferrer" title={u}><Link2 size={ICON.sm} />{sourceLabel(u)}</a></li>)}
                  </ul>
                </section>
              )}
            </>
          )}

          {tab === "trust" && (
            <section className="dsec">
              <h3>Compliance &amp; reliability</h3>
              <dl className="facts">
                <Fact icon={Hash} label="GSTIN">
                  {s.gstin && <span className="gst">
                    <span className="mono">{s.gstin}</span>
                    {s.gst_valid ? <Badge tone="success" icon={ShieldCheck}>Valid</Badge> : <Badge tone="warning" icon={TriangleAlert}>Not fully validated</Badge>}
                  </span>}
                </Fact>
                <Fact icon={Award} label="Certifications">
                  {s.certifications?.length ? <div className="tags">{s.certifications.map((t) => <span key={t} className="tag">{t}</span>)}</div> : null}
                </Fact>
                <Fact icon={Star} label="Google rating">{s.rating ? `${s.rating} ★${s.reviews ? ` (${s.reviews} reviews)` : ""}` : null}</Fact>
                <Fact icon={ShieldCheck} label="Signals">
                  {s.flags?.length ? <div className="flag-list">{s.flags.map((f) => <span key={f} className="flag">{f}</span>)}</div> : null}
                </Fact>
              </dl>
            </section>
          )}
        </div>
      </aside>
    </>
  );
}
