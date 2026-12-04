import { useEffect, useRef, useState } from "react";

const API = "/api";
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

const KIND_LABEL = {
  product: "Manufactured product",
  machinery: "Manufacturing machinery",
  not_manufacturing: "Not a manufacturing item",
};

/**
 * Photo -> AI identification -> human review -> supplier search.
 * `options` are the shared search options; `onJob(job)` starts polling the search.
 */
export default function ImageSearch({ options, onJob, busy }) {
  const [image, setImage] = useState(null); // data URL
  const [ident, setIdent] = useState(null);
  const [product, setProduct] = useState("");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [camera, setCamera] = useState(false);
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
      const r = await fetch(`${API}/identify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: url }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.detail || "Identification failed");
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
      const r = await fetch(`${API}/identifications/${ident.id}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product: product.trim(), reviewer_note: note || null, override, ...options }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Could not start search");
      setIdent({ ...ident, status: "confirmed", confirmed_product: product.trim(), job_id: data.id });
      onJob(data);
    } catch (e) {
      setError(String(e.message || e));
    }
  }

  async function reject() {
    await fetch(`${API}/identifications/${ident.id}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reviewer_note: note || null }),
    }).catch(() => {});
    reset();
  }

  const a = ident?.analysis;
  const pending = ident?.status === "pending_review";
  const notMfg = a?.kind === "not_manufacturing";

  return (
    <div className="imgsearch">
      <div className="row" style={{ marginTop: 0 }}>
        <label className="filebtn">
          Upload photo
          <input type="file" accept="image/*" capture="environment" hidden
                 onChange={(e) => { onFile(e.target.files[0]); e.target.value = ""; }} />
        </label>
        {!camera
          ? <button type="button" className="secondary" onClick={startCamera}>Use camera</button>
          : <button type="button" className="secondary" onClick={stopCamera}>Close camera</button>}
        <span className="muted small">or drop an image below · photo of a part, product or machine</span>
      </div>

      {camera && (
        <div className="camera">
          <video ref={videoRef} autoPlay playsInline muted />
          <button type="button" onClick={snap}>Capture</button>
        </div>
      )}

      {!camera && (
        <div className="imgrow">
          <div className="dropzone"
               onDragOver={(e) => e.preventDefault()}
               onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files[0]); }}>
            {image ? <img src={image} alt="uploaded item" /> : <span className="muted">Drop image here</span>}
          </div>

          <div className="review">
            {loading && <p>Identifying the item…</p>}
            {a && (
              <>
                <h3 style={{ margin: "0 0 6px" }}>
                  Step 1 · AI identification{" "}
                  <span className={`kind ${a.kind}`}>{KIND_LABEL[a.kind]}</span>{" "}
                  <span className="muted small">confidence: {a.confidence}</span>
                </h3>
                <p style={{ margin: "4px 0" }}><b>{a.item_name}</b></p>
                <p className="small" style={{ margin: "4px 0" }}>{a.description}</p>
                {a.manufacturing_process && <p className="small" style={{ margin: "2px 0" }}><b>Process:</b> {a.manufacturing_process}</p>}
                {a.material && <p className="small" style={{ margin: "2px 0" }}><b>Material:</b> {a.material}</p>}
                <p className="small muted" style={{ margin: "2px 0" }}>{a.reason}</p>

                <h3 style={{ margin: "14px 0 6px" }}>Step 2 · Your verification</h3>
                {notMfg && pending && (
                  <p className="error small">The AI does not think this is a manufacturing product or machine.
                    Retake the photo, or correct the product name and choose “Search anyway”.</p>
                )}
                <label>
                  Product to search suppliers for (edit if the AI got it wrong)
                  <input value={product} disabled={!pending} onChange={(e) => setProduct(e.target.value)} />
                </label>
                {a.alternatives.length > 0 && pending && (
                  <div className="small" style={{ marginTop: 6 }}>
                    Or pick:{" "}
                    {a.alternatives.map((x) => (
                      <button type="button" key={x} className="chip" onClick={() => setProduct(x)}>{x}</button>
                    ))}
                  </div>
                )}
                <label style={{ marginTop: 8 }}>
                  Reviewer note (optional)
                  <input value={note} disabled={!pending} onChange={(e) => setNote(e.target.value)}
                         placeholder="e.g. material must be SS316" />
                </label>
                {pending ? (
                  <div className="row">
                    {!notMfg
                      ? <button type="button" disabled={busy || product.trim().length < 2} onClick={() => confirm(false)}>Confirm &amp; find suppliers</button>
                      : <button type="button" disabled={busy || product.trim().length < 2} onClick={() => confirm(true)}>Search anyway</button>}
                    <button type="button" className="secondary" onClick={reject}>Reject &amp; retake</button>
                  </div>
                ) : (
                  <p className="small"><span className="capbadge confirmed">Verified by you</span> Searching suppliers for <b>{ident.confirmed_product}</b>.{" "}
                    <button type="button" className="linkbtn" onClick={reset}>New photo</button></p>
                )}
              </>
            )}
            {!a && !loading && <p className="muted">Upload or capture a photo. The AI identifies it, you confirm, then the supplier search runs.</p>}
          </div>
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
