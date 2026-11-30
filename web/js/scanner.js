// Camera barcode/QR reader. Uses the phone's built-in reader where there is one (Android Chrome),
// otherwise a free open-source reader (zxing) loaded on first use. No AI, nothing leaves the phone.
const FORMATS = ["qr_code", "ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "code_93", "itf", "data_matrix"];
let detectorP = null;

async function getDetector() {
  if (detectorP) return detectorP;
  detectorP = (async () => {
    if ("BarcodeDetector" in window) {
      try { const have = await window.BarcodeDetector.getSupportedFormats(); const f = FORMATS.filter(x => have.includes(x)); if (f.length) return new window.BarcodeDetector({ formats: f }); } catch (e) { }
    }
    const m = await import("https://cdn.jsdelivr.net/npm/barcode-detector@2/+esm");
    const BD = m.BarcodeDetector || m.default?.BarcodeDetector || window.BarcodeDetector || m.default;
    return new BD({ formats: FORMATS });
  })();
  detectorP.catch(() => { detectorP = null; });
  return detectorP;
}

// Starts the back camera in `video` and calls onCode(text, format) for each new code.
// Returns { stop, pause, resume, torch }.
export async function startScanner(video, onCode, onStatus = () => { }) {
  let stream, raf, stopped = false, paused = false, last = "", lastAt = 0, busy = false;
  onStatus("Starting camera…");
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  } catch (e) {
    onStatus(e.name === "NotAllowedError" ? "Camera blocked. Allow camera access for this site in Settings › Safari › Camera, then reload." : "No camera available: " + e.message);
    throw e;
  }
  video.setAttribute("playsinline", ""); video.muted = true; video.srcObject = stream;
  await video.play().catch(() => { });
  let det;
  try { onStatus("Loading barcode reader…"); det = await getDetector(); }
  catch (e) { onStatus("Couldn't load the barcode reader. Type the code below instead."); }
  onStatus(det ? "Point at a barcode or QR label" : "Type the code below");
  const tick = async () => {
    if (stopped) return;
    if (det && !paused && !busy && video.readyState >= 2) {
      busy = true;
      try {
        const res = await det.detect(video);
        const hit = res && res[0];
        if (hit && hit.rawValue) {
          const now = Date.now();
          if (hit.rawValue !== last || now - lastAt > 2500) { last = hit.rawValue; lastAt = now; navigator.vibrate?.(40); onCode(hit.rawValue, hit.format); }
        }
      } catch (e) { }
      busy = false;
    }
    raf = setTimeout(tick, 180);
  };
  tick();
  const track = stream.getVideoTracks()[0];
  return {
    stop() { stopped = true; clearTimeout(raf); stream.getTracks().forEach(t => t.stop()); video.srcObject = null; },
    pause() { paused = true; }, resume() { paused = false; last = ""; },
    async torch(on) { try { await track.applyConstraints({ advanced: [{ torch: on }] }); return true; } catch (e) { return false; } },
    canTorch: !!track.getCapabilities?.().torch
  };
}
