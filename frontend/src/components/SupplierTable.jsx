import { ExternalLink, PanelRightOpen } from "lucide-react";
import { CapabilityBadge, ScoreBadge } from "./SupplierBits.jsx";
import { CopyButton, IconButton } from "./ui.jsx";
import { hostOf, locationOf } from "../lib.js";

/** Compact comparison view. Every other field (evidence, capacity, GSTIN, sources...) is in the details drawer. */
export default function SupplierTable({ rows, onOpen }) {
  return (
    <div className="table-wrap">
      <table className="dt">
        <thead>
          <tr>
            <th scope="col">#</th><th scope="col">Company</th><th scope="col">Match</th><th scope="col">Phone</th>
            <th scope="col">Email</th><th scope="col">Location</th><th scope="col">Website</th><th scope="col">Score</th><th scope="col"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ s, rank }) => (
            <tr key={s.name}>
              <td className="muted">{rank}</td>
              <td className="name-cell">
                <button type="button" className="card-name" onClick={() => onOpen(s)}>{s.name}</button>
                {s.capabilities && <div className="sub">{s.capabilities}</div>}
              </td>
              <td><CapabilityBadge value={s.capability} /></td>
              <td>{s.phone ? <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}><a href={`tel:${s.phone.replace(/[^\d+]/g, "")}`}>{s.phone}</a><CopyButton value={s.phone} label="Copy phone number" /></span> : <span className="muted">—</span>}</td>
              <td>{s.email ? <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}><a href={`mailto:${s.email}`}>{s.email}</a><CopyButton value={s.email} label="Copy email address" /></span> : <span className="muted">—</span>}</td>
              <td>{locationOf(s) || s.address || <span className="muted">—</span>}</td>
              <td>{s.website ? <a className="cell-link" href={s.website} target="_blank" rel="noreferrer" title={s.website}>{hostOf(s.website)}</a> : <span className="muted">—</span>}</td>
              <td><ScoreBadge score={s.score} /></td>
              <td className="cell-actions">
                <IconButton icon={PanelRightOpen} label="View details" onClick={() => onOpen(s)} />
                {s.website && (
                  <IconButton icon={ExternalLink} label="Open website" onClick={() => window.open(s.website, "_blank", "noopener")} />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
