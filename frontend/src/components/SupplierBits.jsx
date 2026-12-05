import { BadgeCheck, CircleCheck, CircleHelp, CircleX, Factory, Globe, Mail, Phone, Store, Wrench } from "lucide-react";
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

export function ScoreBadge({ score }) {
  return (
    <Tooltip text={SCORE_TIP}>
      <span className={`score ${scoreTier(score)}`} tabIndex={0} aria-label={`Reliability score ${score} out of 100`}>{score}</span>
    </Tooltip>
  );
}

/** Phone / email / website row with a copy button. Missing values show "Not available", never a guess. */
export function Contact({ kind, value }) {
  const cfg = {
    phone: { icon: Phone, href: value && `tel:${value.replace(/[^\d+]/g, "")}`, label: "phone number", none: "No phone listed", text: value },
    email: { icon: Mail, href: value && `mailto:${value}`, label: "email address", none: "No email listed", text: value },
    website: { icon: Globe, href: value, label: "website address", none: "No website", text: value && hostOf(value) },
  }[kind];
  const Icon = cfg.icon;
  if (!value) return <div className="contact missing"><Icon size={ICON.md} /><span className="contact-val">{cfg.none}</span></div>;
  return (
    <div className="contact">
      <Icon size={ICON.md} />
      <a href={cfg.href} {...(kind === "website" ? { target: "_blank", rel: "noreferrer" } : {})} title={value}>{cfg.text}</a>
      <CopyButton value={value} label={`Copy ${cfg.label}`} />
    </div>
  );
}
