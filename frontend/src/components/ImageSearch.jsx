import { useEffect, useRef, useState } from "react";
import { BadgeCheck, Camera, CircleAlert, ImagePlus, Loader2, RotateCcw, ScanSearch, Upload, X } from "lucide-react";
import { api } from "../api.js";
import { Badge, Banner, Button, ICON } from "./ui.jsx";

const MAX_SIDE = 1280; // downscale before upload: faster + cheaper, still enough detail

/** Resize any image source (File/Blob or <video>) to a JPEG data URL. */
async function toDataUrl(source) {
  let el = source;
  if (source instanceof Blob) {
    el = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not read that image file."));
      img.src = URL.createObjectURL(source);
    });
  }
  const w = el.videoWidth || el.naturalWidth;
  const h = el.videoHeight || el.naturalHeight;
  const k = Math.min(1, MAX_SIDE / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  canvas.getContext("2d").drawImage(el, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

const KIND = {
  product: { label: "Manufactured product", tone: "success" },
  machinery: { label: "Manufacturing machinery", tone: "success" },
  not_manufacturing: { label: "Not a manufacturing item", tone: "danger" },
};

/**
 * Photo -> AI identification -> human review -> supplier search.
 * `options` are the shared search options; `onJob(job)` starts polling the search.
 */
/** The photo area: a label (click to browse) while empty, a plain box once a photo is shown. */
function Zone({ children, ...rest }) {
  return rest.className.includes("empty") ? <label {...rest}>{children}</label> : <div {...rest}>{children}</div>;
}

export default function ImageSearch({ options, onJob, busy }) {
  const [image, setImage] = useState(null); // data URL
  const [ident, setIdent] = useState(null);
  const [product, setProduct] = useState("");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [camera, setCamera] = useState(false);
  const [over, setOver] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  useEffect(() => () => stopCamera(), []);

  function reset() {
    setImage(null); setIdent(null); setProduct(""); setNote(""); setError("");
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCamera(false);
  }

  async function startCamera() {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;
      setCamera(true);
      reset();
      requestAnimationFrame(() => { if (videoRef.current) videoRef.current.srcObject = stream; });
    } catch {
      setError("Camera not available. Allow camera access, or upload a photo instead.");
    }
  }

  async function snap() {
    const url = await toDataUrl(videoRef.current);
    stopCamera();
    analyze(url);
  }

  async function onFile(file) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return setError("Please choose an image file.");
    try {
      analyze(await toDataUrl(file));
    } catch (e) {
      setError(e.message);
    }
  }

  async function analyze(url) {
    setImage(url); setIdent(null); setError(""); setLoading(true);
    try {
      const data = await api.post("/identify", { image: url });
      setIdent(data);
      setProduct(data.analysis.search_product);
    } catch (e) {
      setError(String(e.message || e));
    } finally {
      setLoading(false);
    }
  }

  async function confirm(override = false) {
    setError("");
    try {
      const data = await api.post(`/identifications/${ident.id}/confirm`,
        { product: product.trim(), reviewer_note: note || null, override, ...options });
      setIdent({ ...ident, status: "confirmed", confirmed_product: product.trim(), job_id: data.id });
      onJob(data);
    } catch (e) {
      setError(String(e.message || e));
    }
  }

  async function reject() {
    await api.post(`/identifications/${ident.id}/reject`, { reviewer_note: note || null }).catch(() => {});
    reset();
  }

  const a = ident?.analysis;
  const pending = ident?.status === "pending_review";
  const notMfg = a?.kind === "not_manufacturing";
  const valid = product.trim().length >= 2;

  return (
    <section className="imgsearch" aria-label="Search by photo">
      <div className="imgsearch-head">
        <h2><ScanSearch size={ICON.lg} /> Search by photo</h2>
        <span className="spacer" />
        <label className="btn btn-secondary" style={{ cursor: "pointer" }}>
          <Upload size={ICON.md} /> Upload photo
          <input type="file" accept="image/*" hidden
                 onChange={(e) => { onFile(e.target.files[0]); e.target.value = ""; }} />
        </label>
        {!camera
          ? <Button icon={Camera} onClick={startCamera}>Use camera</Button>
          : <Button icon={X} onClick={stopCamera}>Close camera</Button>}
      </div>

      {camera && (
        <div className="camera">
          <video ref={videoRef} autoPlay playsInline muted />
          <Button variant="primary" icon={Camera} onClick={snap}>Capture</Button>
        </div>
      )}

      {!camera && (
        <div className="imgrow">
          <Zone className={`dropzone ${image ? "" : "empty"} ${over ? "over" : ""}`}
                onDragOver={(e) => { e.preventDefault(); setOver(true); }}
                onDragLeave={() => setOver(false)}
                onDrop={(e) => { e.preventDefault(); setOver(false); onFile(e.dataTransfer.files[0]); }}>
            {image
              ? <img src={image} alt="Uploaded item" />
              : <>
                  <input type="file" accept="image/*" className="sr-only"
                         onChange={(e) => { onFile(e.target.files[0]); e.target.value = ""; }} />
                  <span className="dz-ico"><ImagePlus size={26} /></span>
                  <b>Drop a photo here</b>
                  <span>or <u>browse files</u></span>
                  <span className="field-hint">JPG, PNG or WebP. A part, product or machine.</span>
                </>}
          </Zone>

          <div className="review">
            {loading && <Banner tone="info" icon={Loader2} title="Identifying the item…">The AI is looking at your photo. Nothing is searched yet.</Banner>}
            {!a && !loading && (
              <div className="how">
                <div className="how-title"><ScanSearch size={ICON.md} /> How photo search works</div>
                <ol className="how-steps">
                  <li><span className="n">1</span><div><b>Upload or take a photo</b><span className="d">A part, a finished product or a machine.</span></div></li>
                  <li><span className="n">2</span><div><b>The AI identifies it</b><span className="d">It names the item and suggests the process and material. Nothing is searched yet.</span></div></li>
                  <li><span className="n">3</span><div><b>You confirm or correct it</b><span className="d">Then we find suppliers and check each one on its own website.</span></div></li>
                </ol>
              </div>
            )}
            {a && (
              <>
                <div className="step">
                  <div className="step-title">
                    Step 1 · AI identification
                    <Badge tone={KIND[a.kind].tone}>{KIND[a.kind].label}</Badge>
                    <Badge>{a.confidence} confidence</Badge>
                  </div>
                  <div className="step-name">{a.item_name}</div>
                  <p className="muted" style={{ fontSize: "var(--fs-sm)" }}>{a.description}</p>
                  {(a.manufacturing_process || a.material) && (
                    <div className="tags">
                      {a.manufacturing_process && <span className="tag">Process: {a.manufacturing_process}</span>}
                      {a.material && <span className="tag">Material: {a.material}</span>}
                    </div>
                  )}
                  <p className="field-hint">{a.reason}</p>
                </div>

                <div className="step">
                  <div className="step-title">Step 2 · Your verification</div>
                  {notMfg && pending && (
                    <Banner tone="danger" icon={CircleAlert}>
                      The AI doesn’t think this is a manufacturing product or machine. Retake the photo, or correct the name and choose “Search anyway”.
                    </Banner>
                  )}
                  <div className="field">
                    <label className="field-label" htmlFor="img-product">Product to search suppliers for <span className="field-hint">edit if the AI got it wrong</span></label>
                    <input id="img-product" className="input" value={product} disabled={!pending} onChange={(e) => setProduct(e.target.value)} />
                  </div>
                  {a.alternatives.length > 0 && pending && (
                    <div className="alt-chips">
                      Or pick:
                      {a.alternatives.map((x) => <button type="button" key={x} onClick={() => setProduct(x)}>{x}</button>)}
                    </div>
                  )}
                  <div className="field">
                    <label className="field-label" htmlFor="img-note">Reviewer note <span className="field-hint">optional</span></label>
                    <input id="img-note" className="input" value={note} disabled={!pending} onChange={(e) => setNote(e.target.value)} placeholder="e.g. material must be SS316" />
                  </div>
                  {pending ? (
                    <div className="row-actions">
                      <Button variant="primary" icon={BadgeCheck} disabled={busy || !valid} onClick={() => confirm(notMfg)}>
                        {notMfg ? "Search anyway" : "Confirm & find suppliers"}
                      </Button>
                      <Button icon={RotateCcw} onClick={reject}>Reject & retake</Button>
                    </div>
                  ) : (
                    <p style={{ fontSize: "var(--fs-sm)" }}>
                      <Badge tone="success" icon={BadgeCheck}>Verified by you</Badge>{" "}
                      Searching suppliers for <b>{ident.confirmed_product}</b>.{" "}
                      <button type="button" className="link-btn" onClick={reset}>New photo</button>
                    </p>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {error && <Banner tone="danger" icon={CircleAlert}>{error}</Banner>}
    </section>
  );
}
