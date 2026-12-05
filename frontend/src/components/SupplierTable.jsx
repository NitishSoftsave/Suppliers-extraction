import { useCallback, useEffect, useRef, useState } from "react";
import { Calendar, ChevronsDown, ExternalLink, Globe, Mail, MapPin, PanelRightOpen, Phone } from "lucide-react";
import ActionMenu from "./ActionMenu.jsx";
import { Avatar, CapabilityBadge, ScoreBadge } from "./SupplierBits.jsx";
import { CopyButton, ICON } from "./ui.jsx";
import { hostOf, locationOf, splitPhones } from "../lib.js";

/** One contact line (icon, link, optional "+N", copy button). Missing values read "No phone listed", never a guess. */
function Line({ icon: Icon, value, shown, href, copyLabel, more, none }) {
  if (!value) return <div className="cl none"><Icon size={ICON.sm} /><span>{none}</span></div>;
  return (
    <div className="cl">
      <Icon size={ICON.sm} />
      <a href={href} title={value}>{shown}</a>
      {more > 0 && <span className="more" title={value}>+{more}</span>}
      <span className="cell-copy"><CopyButton value={value} label={copyLabel} /></span>
    </div>
  );
}

/**
 * Comparison table. Header, rank + company and the actions column stay in view while you scroll; shadows show
 * when there is more to the side. Click a row (or the name) for the full details drawer.
 */
export default function SupplierTable({ rows, onOpen }) {
  const ref = useRef(null);
  const [edge, setEdge] = useState({ left: false, right: false, more: false });
  const check = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    const scrolls = el.scrollHeight > el.clientHeight + 1; // more rows than fit in the 7-row window
    const more = scrolls && el.scrollTop + el.clientHeight < el.scrollHeight - 2;
    setEdge((e) => (e.left === left && e.right === right && e.more === more && e.scrolls === scrolls ? e : { left, right, more, scrolls }));
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [check]);

  const openFromRow = (e, s) => {
    if (e.target.closest("a, button, [role='button']")) return; // links and buttons keep their own action
    onOpen(s);
  };

  return (
    <div className="table-shell" data-left={edge.left} data-right={edge.right}>
      <div className="table-wrap" ref={ref} onScroll={check} tabIndex={0} role="region" aria-label="Suppliers table, scrollable">
        <table className="dt">
          <thead>
            <tr>
              <th scope="col" className="c-rank">#</th>
              <th scope="col" className="c-co">Company</th>
              <th scope="col" className="c-match">Match</th>
              <th scope="col" className="c-score">Score</th>
              <th scope="col" className="c-loc">Location</th>
              <th scope="col" className="c-contact">Contact</th>
              <th scope="col" className="c-act">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ s, rank }) => {
              const phones = splitPhones(s.phone);
              const loc = locationOf(s) || s.address;
              return (
                <tr key={s.name} data-cap={s.capability} style={{ "--i": Math.min(rank - 1, 10) }} onClick={(e) => openFromRow(e, s)}>
                  <td className="c-rank"><span className="rank-n">{rank}</span></td>
                  <td className="c-co">
                    <div className="co">
                      <Avatar name={s.name} />
                      <div className="co-text">
                        <button type="button" className="card-name" title={s.name} onClick={() => onOpen(s)}>{s.name}</button>
                        {s.website
                          ? <a className="sub host" href={s.website} target="_blank" rel="noreferrer" title={s.website}><Globe size={ICON.sm} />{hostOf(s.website)}</a>
                          : <span className="sub muted">No website</span>}
                      </div>
                    </div>
                  </td>
                  <td className="c-match"><CapabilityBadge value={s.capability} /></td>
                  <td className="c-score"><ScoreBadge score={s.score} /></td>
                  <td className="c-loc">
                    <div className="loc" title={loc || undefined}>
                      <MapPin size={ICON.sm} /><span>{loc || <span className="muted">Not available</span>}</span>
                    </div>
                    {s.established_year && <div className="since"><Calendar size={ICON.sm} />Since {s.established_year}</div>}
                  </td>
                  <td className="c-contact">
                    <Line icon={Phone} value={s.phone} shown={phones[0]} href={`tel:${(phones[0] || "").replace(/\(.*?\)/g, "").replace(/[^\d+]/g, "")}`}
                          more={phones.length - 1} copyLabel="Copy phone number" none="No phone listed" />
                    <Line icon={Mail} value={s.email} shown={s.email} href={`mailto:${s.email}`} copyLabel="Copy email address" none="No email listed" />
                  </td>
                  <td className="c-act">
                    <ActionMenu label={`Actions for ${s.name}`} items={[
                      { label: "View details", icon: PanelRightOpen, onSelect: () => onOpen(s) },
                      ...(s.website ? [{ label: "Open website", icon: ExternalLink, onSelect: () => window.open(s.website, "_blank", "noopener") }] : []),
                    ]} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {edge.scrolls && (
        <div className="table-foot" aria-hidden="true">
          {edge.more
            ? <><ChevronsDown size={ICON.md} /> Scroll for more: {rows.length} suppliers in total</>
            : <>All {rows.length} suppliers shown</>}
        </div>
      )}
    </div>
  );
}
