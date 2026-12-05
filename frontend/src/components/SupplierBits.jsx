import { useEffect, useRef, useState } from "react";
import { BadgeCheck, CircleCheck, CircleHelp, CircleX, Factory, Globe, Mail, Phone, Quote, Store, Wrench } from "lucide-react";
import { Badge, CopyButton, ICON, Tooltip } from "./ui.jsx";
import { BUSINESS, CAPABILITY, SCORE_TIP, hostOf, scoreTier } from "../lib.js";

const CAP_ICON = { confirmed: BadgeCheck, likely: CircleCheck, unverified: CircleHelp, no: CircleX };
const TYPE_ICON = { manufacturer: Factory, job_work: Wrench, trader: Store };

export function CapabilityBadge({ value }) {
  const c = CAPABILITY[value] || CAPABILITY.unverified;
  return (
    <Tooltip text={c.tip}>
      <span tabIndex={0}><Badge tone={c.tone} icon={CAP_ICON[value] || CircleHelp}>{c.label}</Badge></span>
    </Tooltip>
  );
}

export function TypeBadge({ value }) {
  if (!value || value === "unknown") return null;
  return <Badge icon={TYPE_ICON[value]}>{BUSINESS[value]}</Badge>;
}

const NOISE = /\b(pvt|private|ltd|limited|llp|inc|co|the|and)\b\.?/gi;
const initials = (name) => {
  const words = name.replace(NOISE, " ").split(/[^A-Za-z0-9]+/).filter(Boolean);
  return ((words[0]?.[0] || name[0] || "?") + (words[1]?.[0] || "")).toUpperCase();
};
const hueOf = (name) => [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
// Brand-only monogram colours (navy tones plus one deep orange), picked stably from the company name.
const AVATAR_TONES = ["#202020", "#363636", "#4a4a4a", "#171717", "#5a4a2a", "#8a6a22"];

/** Company monogram: initials on a brand colour that is stable per company name (no logos are fetched). */
export function Avatar({ name, size }) {
  const tone = AVATAR_TONES[hueOf(name) % AVATAR_TONES.length];
  return (
    <span className={`avatar ${size === "lg" ? "avatar-lg" : ""}`} aria-hidden="true" style={{ background: tone }}>
      {initials(name)}
    </span>
  );
}

/** Reliability score as a progress ring (0-100). Fills in on mount. */
export function ScoreBadge({ score, size }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(score));
    return () => cancelAnimationFrame(id);
  }, [score]);
  const R = 19, C = 2 * Math.PI * R;
  return (
    <Tooltip text={SCORE_TIP}>
      <span className={`ring ${scoreTier(score)} ${size === "lg" ? "ring-lg" : ""}`} tabIndex={0}
            role="img" aria-label={`Reliability score ${score} out of 100`}>
        <svg viewBox="0 0 44 44" aria-hidden="true">
          <circle className="track" cx="22" cy="22" r={R} fill="none" strokeWidth="4" />
          <circle className="bar" cx="22" cy="22" r={R} fill="none" strokeWidth="4"
                  strokeDasharray={C} strokeDashoffset={C * (1 - shown / 100)} />
        </svg>
        <b>{score}</b>
      </span>
    </Tooltip>
  );
}

/** Phone / email / website row with a copy button. Missing values show "Not available", never a guess. */
/** "+91 99879 95568; +91 88501 93586" -> two numbers (a single `tel:` link cannot dial both). */
const phoneParts = (v) => {
  const parts = v.split(/\s*(?:;|,|\/|\bor\b)\s*/i).map((x) => x.trim()).filter(Boolean);
  return parts.length ? parts : [v];
};
const telHref = (v) => `tel:${v.replace(/[^\d+]/g, "")}`;

/** `detailed` (drawer): labelled row with an icon tile and every phone number on its own line. Default: compact row for cards. */
export function Contact({ kind, value, detailed = false }) {
  const cfg = {
    phone: { icon: Phone, title: "Phone", href: value && telHref(phoneParts(value)[0]), label: "phone number", none: "No phone listed", text: value },
    email: { icon: Mail, title: "Email", href: value && `mailto:${value}`, label: "email address", none: "No email listed", text: value },
    website: { icon: Globe, title: "Website", href: value, label: "website address", none: "No website", text: value && hostOf(value) },
  }[kind];
  const Icon = cfg.icon;
  const external = kind === "website" ? { target: "_blank", rel: "noreferrer" } : {};

  if (detailed) {
    return (
      <div className={`contact contact-lg ${value ? "" : "missing"}`}>
        <span className="contact-ico"><Icon size={ICON.md} /></span>
        <div className="contact-body">
          <span className="contact-label">{cfg.title}</span>
          {!value && <span className="contact-val">{cfg.none}</span>}
          {value && kind === "phone" && phoneParts(value).map((n) => <a key={n} href={telHref(n)} title={`Call ${n}`}>{n}</a>)}
          {value && kind !== "phone" && <a href={cfg.href} {...external} title={value}>{cfg.text}</a>}
        </div>
        {value && <CopyButton value={value} label={`Copy ${cfg.label}`} />}
      </div>
    );
  }
  if (!value) return <div className="contact missing"><Icon size={ICON.md} /><span className="contact-val">{cfg.none}</span></div>;
  return (
    <div className="contact">
      <Icon size={ICON.md} />
      <a href={cfg.href} {...external} title={value}>{cfg.text}</a>
      <CopyButton value={value} label={`Copy ${cfg.label}`} />
    </div>
  );
}

const EVIDENCE = {
  confirmed: { label: "Confirmed on their website", icon: BadgeCheck },
  likely: { label: "Closest match found", icon: CircleCheck },
  unverified: { label: "Not confirmed", icon: CircleHelp },
};

/**
 * "Proof panel": what the company says, labelled by how far we could confirm it (tone follows the match badge).
 * Clamped to 3 lines on cards with a "Read more" that only appears when text is actually cut; `full` never clamps.
 */
export function EvidenceQuote({ text, capability, full }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (full || !el || open) return undefined;
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(measure); // the card changes width with the window
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, open, full]);
  const meta = EVIDENCE[capability] || { label: "What the company says", icon: Quote };
  const Icon = meta.icon;
  return (
    <div className={`evidence ${full ? "full" : ""}`} data-cap={capability}>
      <Quote className="ev-mark" size={46} aria-hidden="true" />
      <div className="ev-head"><span className="ev-ico"><Icon size={ICON.sm} /></span>{meta.label}</div>
      <q ref={ref} className={open || full ? "open" : ""}>{text}</q>
      {!full && (cut || open) && (
        <button type="button" className="evidence-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Read more"}
        </button>
      )}
    </div>
  );
}
