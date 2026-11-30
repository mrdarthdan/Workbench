// Label images for thermal printers. Each label is a PNG at the printer's 203 dpi,
// sized to the roll, so any printer app (Jadens Printer today) prints it 1:1 from the share sheet.
import { esc, openDialog, toast, $, $$ } from "./app.js";

export const SIZES = [
  { id: "2.25x1.25", name: "2.25 × 1.25 in", w: 2.25, h: 1.25 },
  { id: "2x1", name: "2 × 1 in", w: 2, h: 1 },
  { id: "4x6", name: "4 × 6 in (shipping roll)", w: 4, h: 6 }
];
export const PRINTERS = [
  { id: "jadens", name: "JADENS (Bluetooth)", dpi: 203, how: "Tap Share, then pick Jadens Printer. In the Jadens app set the paper to the same size." }
];
const DPI = 203;
const getSize = () => SIZES.find(s => s.id === localStorage.getItem("wb-label-size")) || SIZES[0];

let QR = null;
async function qrLib() {
  if (QR) return QR;
  const m = await import("https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm");
  QR = m.default || m.qrcode || m;
  return QR;
}
// Draws a QR code into a square canvas of `size` px, whole pixels per module so it stays sharp on a thermal head.
async function qrCanvas(text, size) {
  const make = await qrLib();
  const qr = make(0, "M"); qr.addData(text); qr.make();
  const n = qr.getModuleCount(), cell = Math.max(1, Math.floor(size / n)), px = cell * n;
  const c = document.createElement("canvas"); c.width = c.height = px;
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, px, px); g.fillStyle = "#000";
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) g.fillRect(k * cell, r * cell, cell, cell);
  return c;
}
export const appBase = () => location.origin + location.pathname;
export const itemUrl = code => appBase() + "#/i/" + encodeURIComponent(code);
export const locUrl = code => appBase() + "#/loc/" + encodeURIComponent(code);

function wrap(ctx, text, maxW, maxLines) {
  const words = String(text || "").split(/\s+/).filter(Boolean); const lines = []; let cur = "";
  for (const w of words) {
    const t = cur ? cur + " " + w : w;
    if (ctx.measureText(t).width <= maxW) cur = t;
    else { if (cur) lines.push(cur); cur = w; if (lines.length === maxLines) break; }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) {
    let l = lines[maxLines - 1]; while (l && ctx.measureText(l + "…").width > maxW) l = l.slice(0, -1); lines[maxLines - 1] = l + "…";
  }
  return lines;
}

// spec: { code, title, sub, url }
export async function drawLabel(spec, size = getSize()) {
  const W = Math.round(size.w * DPI), H = Math.round(size.h * DPI);
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H); ctx.fillStyle = "#000";
  const pad = Math.round(DPI * 0.08);
  const portrait = H > W * 1.2;
  const qc = await qrCanvas(spec.url || spec.code, Math.round(portrait ? Math.min(W - pad * 4, H * 0.55) : H - pad * 2));
  const qs = qc.width;
  ctx.imageSmoothingEnabled = false;
  const font = (px, w = 700) => `${w} ${Math.round(px)}px Inter, Arial, sans-serif`;
  if (portrait) {
    const qx = (W - qs) / 2; ctx.drawImage(qc, qx, pad * 2, qs, qs);
    let y = pad * 2 + qs + pad * 2;
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    ctx.font = font(H * 0.07); ctx.fillText(spec.code, W / 2, y); y += H * 0.085;
    ctx.font = font(H * 0.045, 600); for (const l of wrap(ctx, spec.title, W - pad * 4, 3)) { ctx.fillText(l, W / 2, y); y += H * 0.055; }
    if (spec.sub) { ctx.font = font(H * 0.035, 400); for (const l of wrap(ctx, spec.sub, W - pad * 4, 2)) { ctx.fillText(l, W / 2, y + pad); y += H * 0.045; } }
  } else {
    ctx.drawImage(qc, pad, pad, qs, qs);
    const x = pad * 2 + qs, tw = W - x - pad;
    ctx.textAlign = "left"; ctx.textBaseline = "top";
    let y = pad;
    ctx.font = font(H * 0.2); ctx.fillText(spec.code, x, y); y += H * 0.24;
    ctx.font = font(H * 0.13, 600); for (const l of wrap(ctx, spec.title, tw, spec.sub ? 3 : 4)) { ctx.fillText(l, x, y); y += H * 0.155; }
    if (spec.sub) { ctx.font = font(H * 0.105, 400); const l = wrap(ctx, spec.sub, tw, 1)[0]; if (l) ctx.fillText(l, x, H - pad - H * 0.12); }
  }
  return c;
}

const toFile = (canvas, name) => new Promise(r => canvas.toBlob(b => r(new File([b], name, { type: "image/png" })), "image/png"));

// Shows a preview, then hands the PNGs to the share sheet (or downloads them on a computer).
export async function printLabels(specs) {
  if (!specs.length) return;
  const d = openDialog(`<div class="dh"><h2>Print ${specs.length} label${specs.length === 1 ? "" : "s"}</h2><button class="x" data-close aria-label="Close">×</button></div>
    <div class="db">
      <div class="row">
        <label class="f grow">Label size<select class="i" id="lsz">${SIZES.map(s => `<option value="${s.id}" ${getSize().id === s.id ? "selected" : ""}>${s.name}</option>`).join("")}</select></label>
        <label class="f grow">Printer<select class="i" id="lpr">${PRINTERS.map(p => `<option>${esc(p.name)}</option>`).join("")}<option disabled>Brother, Dymo, AirPrint: coming later</option></select></label>
      </div>
      <div id="lprev" class="row" style="gap:12px;align-items:flex-start"><span class="muted small">Making labels…</span></div>
      <p class="small muted" style="margin:0">${esc(PRINTERS[0].how)}</p>
    </div>
    <div class="df"><button class="btn" data-close>Cancel</button><button class="btn primary" id="lgo" disabled>Share to printer</button></div>`);
  let canvases = [], files = [];
  const build = async () => {
    const size = SIZES.find(s => s.id === $("#lsz", d).value) || SIZES[0];
    localStorage.setItem("wb-label-size", size.id);
    $("#lgo", d).disabled = true; $("#lprev", d).innerHTML = `<span class="muted small">Making labels…</span>`;
    try {
      canvases = [];
      for (const s of specs) canvases.push(await drawLabel(s, size));
      const box = $("#lprev", d); box.innerHTML = "";
      canvases.slice(0, 12).forEach(c => { c.style.cssText = `width:${size.h > size.w ? 120 : 210}px;height:auto;border:1px solid #DDD8CE;border-radius:6px;background:#fff`; box.appendChild(c); });
      if (canvases.length > 12) box.insertAdjacentHTML("beforeend", `<span class="small muted">+${canvases.length - 12} more</span>`);
      // Files are ready before the tap, because Safari only opens the share sheet straight from a tap.
      files = await Promise.all(canvases.map((c, i) => toFile(c, `${specs[i].code || "label"}.png`)));
      $("#lgo", d).disabled = false;
    } catch (e) { $("#lprev", d).innerHTML = `<span class="small" style="color:var(--bad)">Couldn't make the labels: ${esc(e.message)}. Check the internet connection and try again.</span>`; }
  };
  $("#lsz", d).onchange = build;
  $("#lgo", d).onclick = async () => {
    if (navigator.canShare && navigator.canShare({ files })) {
      try { await navigator.share({ files, title: "Benchwright labels" }); d.close(); } catch (e) { if (e.name !== "AbortError") toast("Sharing failed: " + e.message); }
    } else {
      files.forEach(f => { const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); });
      toast("Labels downloaded. Open them in your printer's app."); d.close();
    }
  };
  build();
}
