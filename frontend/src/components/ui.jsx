import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, Info, Loader2 } from "lucide-react";

/* Icon sizes used everywhere: 14 (inline text), 16 (controls), 20 (headings / empty states). */
export const ICON = { sm: 14, md: 16, lg: 20 };

/** Tooltip rendered in a portal so tables / scroll areas never clip it. Shows on hover and keyboard focus. */
export function Tooltip({ text, children, side = "top" }) {
  const [pos, setPos] = useState(null);
  const ref = useRef(null);
  const id = useId();
  // A tooltip must never outlive the moment it was meant for: any click, key press, scroll or resize closes it.
  useEffect(() => {
    if (!pos) return undefined;
    const hide = () => setPos(null);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("keydown", hide, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    window.addEventListener("blur", hide);
    return () => {
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("keydown", hide, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
      window.removeEventListener("blur", hide);
    };
  }, [pos]);
  if (!text) return children;
  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const flip = side === "top" && r.top < 56;
    setPos({ x: Math.min(Math.max(r.left + r.width / 2, 140), window.innerWidth - 140), y: side === "top" && !flip ? r.top - 8 : r.bottom + 8, below: side !== "top" || flip });
  };
  return (
    <>
      <span ref={ref} className="tip-wrap" aria-describedby={pos ? id : undefined}
            onMouseEnter={show} onMouseLeave={() => setPos(null)} onBlur={() => setPos(null)}
            onFocus={(e) => { if (e.target.matches?.(":focus-visible")) show(); }}>
        {children}
      </span>
      {pos && createPortal(
        <div role="tooltip" id={id} className="tooltip"
             style={{ left: pos.x, top: pos.y, transform: `translate(-50%, ${pos.below ? "0" : "-100%"})` }}>
          {text}
        </div>, document.body)}
    </>
  );
}

/** Small (i) icon with an explanatory tooltip. */
export function InfoTip({ text }) {
  return (
    <Tooltip text={text}>
      <span className="info-dot" role="img" tabIndex={0} aria-label={text}><Info size={ICON.sm} /></span>
    </Tooltip>
  );
}

export function Button({ variant = "secondary", size, icon: Icon, loading, block, disabled, className = "", children, ...rest }) {
  const cls = ["btn", `btn-${variant}`, size && `btn-${size}`, block && "btn-block", className].filter(Boolean).join(" ");
  return (
    <button type="button" className={cls} {...rest} disabled={loading || disabled}>
      {loading ? <Loader2 size={ICON.md} className="spin" /> : Icon && <Icon size={ICON.md} />}
      {children}
    </button>
  );
}

/**
 * A framed, scrollable viewport. Soft fades at the top / bottom appear only when there is more to scroll to
 * (so a card is never chopped by a hard edge). `data-top` / `data-bottom` drive the fades in CSS.
 */
export function ScrollFrame({ children, label }) {
  const ref = useRef(null);
  const [edge, setEdge] = useState({ top: true, bottom: true });
  const check = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const top = el.scrollTop <= 2;
    const bottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
    setEdge((e) => (e.top === top && e.bottom === bottom ? e : { top, bottom }));
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    check();
    const ro = new ResizeObserver(check); // card heights change as AI summaries load
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [check]);
  return (
    <div className="scroll-wrap" data-top={edge.top} data-bottom={edge.bottom}>
      <div ref={ref} className="cards-scroll" tabIndex={0} role="region" aria-label={label} onScroll={check}>
        {children}
      </div>
      <span className="fade fade-top" aria-hidden="true" />
      <span className="fade fade-bottom" aria-hidden="true" />
    </div>
  );
}

/** Icon-only button. `label` is both the tooltip and the accessible name. */
export function IconButton({ icon: Icon, label, size = ICON.md, side, ...rest }) {
  return (
    <Tooltip text={label} side={side}>
      <button type="button" className="btn-icon" aria-label={label} {...rest}><Icon size={size} /></button>
    </Tooltip>
  );
}

export function Badge({ tone = "neutral", icon: Icon, children }) {
  return <span className={`badge badge-${tone}`}>{Icon && <Icon size={ICON.sm} />}{children}</span>;
}

export function Switch({ checked, onChange, title, description, info }) {
  return (
    <label className="switch-row">
      <span className="switch-text">
        <span className="switch-title">{title}{info && <InfoTip text={info} />}</span>
        {description && <span className="switch-desc">{description}</span>}
      </span>
      <span className="switch">
        <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span />
      </span>
    </label>
  );
}

export function Segmented({ options, value, onChange, label, full }) {
  return (
    <div className={`seg ${full ? "seg-full" : ""}`} role="group" aria-label={label}>
      {options.map(({ value: v, label: l, icon: Icon, tip }) => {
        const btn = (
          <button type="button" key={v} className={v === value ? "on" : ""} aria-pressed={v === value} onClick={() => onChange(v)}>
            {Icon && <Icon size={ICON.md} />}{l}
          </button>
        );
        return tip ? <Tooltip key={v} text={tip}>{btn}</Tooltip> : btn;
      })}
    </div>
  );
}

export function Banner({ tone = "info", icon: Icon, title, action, children }) {
  return (
    <div className={`banner banner-${tone}`} role={tone === "danger" ? "alert" : "status"}>
      {Icon && <Icon size={ICON.lg} />}
      <div className="banner-body">
        {title && <div className="banner-title">{title}</div>}
        {children && <div>{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, children, action }) {
  return (
    <div className="empty">
      <span className="empty-icon"><Icon size={ICON.lg} /></span>
      <h3>{title}</h3>
      {children}
      {action}
    </div>
  );
}

export function Skeleton({ w = "100%", h = 12, style }) {
  return <div className="skeleton" style={{ width: w, height: h, ...style }} aria-hidden="true" />;
}

/** Copy-to-clipboard icon button with a "Copied" confirmation. */
export function CopyButton({ value, label }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return undefined;
    const t = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(t);
  }, [done]);
  async function copy() {
    try { await navigator.clipboard.writeText(value); setDone(true); } catch { /* clipboard blocked */ }
  }
  return <IconButton icon={done ? Check : Copy} label={done ? "Copied" : label} size={ICON.sm} onClick={copy} />;
}
