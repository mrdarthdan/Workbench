// Phone scanning: In / Out / Count / Move / Find. Scan a location label to set where you are,
// then scan items. Nothing saves until you press the confirm button.
import { S, $, $$, esc, mount, project, toast, go } from "./app.js";
import { reloadInv, resolveCode, move, locPath, locOptions, projOptions, qtyText, isLow, itemDialog, findItem } from "./inventory.js";
import { startScanner } from "./scanner.js";
import { unitName, packsOf, toBase, unitsFor, fmtQty } from "./units.js";

const MODES = [["in", "In"], ["out", "Out"], ["count", "Count"], ["move", "Move"], ["find", "Find"]];
let scanner = null, here = null, mode = localStorage.getItem("wb-scan-mode") || "out", done = 0;
export function stopScan() { scanner?.stop(); scanner = null; }

export async function renderScan(params) {
  if (!S.inv) { try { await reloadInv(); } catch (e) { mount(`<div class="empty">Couldn't load inventory: ${esc(e.message)}</div>`, "#/scan"); return; } }
  if (params.get("loc")) here = S.locs.find(l => l.id === params.get("loc") || l.code === params.get("loc")) || here;
  stopScan();
  mount(`<div class="scanpage">
    <div class="scanhead">
      <a href="#/inv" class="btn sm" style="background:rgba(255,255,255,.14);border:0;color:#fff">Done</a>
      <div class="seg dark" role="tablist" aria-label="Scan mode">${MODES.map(([k, n]) => `<button role="tab" aria-selected="${mode === k}" class="${mode === k ? "on" : ""}" data-mode="${k}">${n}</button>`).join("")}</div>
      <button class="btn sm" id="torch" style="background:rgba(255,255,255,.14);border:0;color:#fff" aria-label="Flashlight" hidden>Light</button>
    </div>
    <div class="viewfinder"><video id="vid" playsinline muted></video><div class="reticle"></div><div class="sstat" id="sstat">Starting camera…</div></div>
    <div class="herechip"><button class="btn sm" id="here">${here ? `${modeVerb()}: ${esc(locPath(here.id))} ✕` : "Scan a location label first, or tap to pick one"}</button></div>
    <div class="sheet" id="sheet">
      <form class="row" id="typed" style="flex-wrap:nowrap"><input class="i" id="tcode" placeholder="Type a code, barcode or serial" aria-label="Type a code" autocomplete="off"><button class="btn">Find</button></form>
      <div id="result"><div class="small muted" style="text-align:center;padding:8px">Scan a barcode, a Benchwright tag or a location label.</div></div>
      <div class="small muted" style="text-align:center">${done ? `This session: ${done} saved` : "Nothing saves until you confirm"}</div>
    </div>
  </div>`, "#/scan", async main => {
    $$("[data-mode]", main).forEach(b => b.onclick = () => { mode = b.dataset.mode; localStorage.setItem("wb-scan-mode", mode); $$("[data-mode]", main).forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-selected", x === b); }); paintHere(); $("#result").innerHTML = ""; scanner?.resume(); });
    $("#here", main).onclick = () => { if (here) { here = null; paintHere(); } else pickHere(); };
    $("#typed", main).onsubmit = e => { e.preventDefault(); const v = $("#tcode").value.trim(); if (v) { $("#tcode").value = ""; handle(v); } };
    try {
      scanner = await startScanner($("#vid", main), code => handle(code), s => { const el = $("#sstat"); if (el) el.textContent = s; });
      if (scanner.canTorch) { const t = $("#torch", main); t.hidden = false; let on = false; t.onclick = async () => { on = !on; await scanner.torch(on); }; }
    } catch (e) { }
  });
}
const modeVerb = () => ({ in: "Putting into", out: "Taking out of", count: "Counting", move: "Moving to", find: "In" }[mode]);
function paintHere() { const b = $("#here"); if (b) b.textContent = here ? `${modeVerb()}: ${locPath(here.id)} ✕` : "Scan a location label first, or tap to pick one"; }
function pickHere() {
  const r = $("#result");
  r.innerHTML = `<div class="scard"><label class="f">Where are you?<select class="i" id="pickloc">${locOptions("", "Pick a location…")}</select></label>${S.locs.length ? "" : '<div class="small muted">No locations yet. Add them on the Inventory page.</div>'}</div>`;
  $("#pickloc").onchange = e => { here = S.locs.find(l => l.id === e.target.value) || null; paintHere(); r.innerHTML = ""; };
}

function handle(raw) {
  scanner?.pause();
  const hit = resolveCode(raw);
  const r = $("#result"); if (!r) return;
  const resume = () => { r.innerHTML = ""; scanner?.resume(); };
  if (hit.type === "loc") {
    here = hit.loc; paintHere();
    const n = S.inv.filter(i => i.location_id === here.id && !i.retired).length;
    r.innerHTML = `<div class="scard"><div class="small" style="color:var(--good);font-weight:600">Location ${esc(here.code)}</div><div class="stitle">${esc(locPath(here.id))}</div><div class="small muted">${n} item${n === 1 ? "" : "s"} here. Now scan items.</div>
      <div class="row" style="margin-top:10px"><a class="btn sm" href="#/inv?loc=${here.id}">See what's here</a><button class="btn sm primary" id="go">Keep scanning</button></div></div>`;
    $("#go").onclick = resume; return;
  }
  if (hit.type === "unknown") {
    r.innerHTML = `<div class="scard"><div class="small" style="color:#A14A10;font-weight:600">Not in Benchwright yet</div><div class="stitle" style="font-family:ui-monospace,Menlo,monospace;font-size:16px;word-break:break-all">${esc(raw)}</div>
      <div class="small muted">Add it once and the next scan of this barcode finds it.</div>
      <div class="row" style="margin-top:10px"><button class="btn sm" id="skip">Scan again</button><button class="btn sm primary" id="add">Add new item</button></div></div>`;
    $("#skip").onclick = resume;
    $("#add").onclick = () => itemDialog({ barcode: /^https?:/.test(raw) ? "" : raw, location_id: here?.id, kind: "supply", qty: mode === "in" ? 1 : 0 }, () => { done++; renderScan(new URLSearchParams()); });
    return;
  }
  sheetFor(hit.item, resume);
}

function sheetFor(it, resume) {
  const r = $("#result"); const P = it.kind === "property";
  if (mode === "find") {
    r.innerHTML = `<div class="scard">${head(it)}<div class="row" style="margin-top:10px"><button class="btn sm" id="again">Scan next</button><a class="btn sm primary" href="#/i/${esc(it.code)}">Open</a></div></div>`;
    $("#again").onclick = resume; return;
  }
  if (P && (mode === "in" || mode === "move" || mode === "count")) {
    r.innerHTML = `<div class="scard">${head(it)}
      <label class="f" style="margin-top:10px">${mode === "count" ? "Seen at" : "Move to"}<select class="i" id="to">${locOptions(here?.id || it.location_id || "")}</select></label>
      <div class="row" style="margin-top:10px"><button class="btn" id="again">Scan next</button><button class="btn primary grow" id="ok">${mode === "count" ? "Confirm it's here" : "Move it"}</button></div></div>`;
    $("#again").onclick = resume;
    $("#ok").onclick = async () => { const to = $("#to").value || null; await move(it, "move", null, { location: to, note: mode === "count" ? "Checked on a count" : null }); done++; toast(`${it.name} → ${locPath(to) || "no location"}`); resume(); };
    return;
  }
  if (P && mode === "out") {
    r.innerHTML = `<div class="scard">${head(it)}
      <label class="f" style="margin-top:10px">What happened<select class="i" id="cond">${["Lent out", "Broken", "Sold", "Gone"].map(c => `<option>${c}</option>`).join("")}</select></label>
      <label class="f">Note<input class="i" id="note" placeholder="Who has it, why"></label>
      <div class="row" style="margin-top:10px"><button class="btn" id="again">Scan next</button><button class="btn primary grow" id="ok">Save</button></div></div>`;
    $("#again").onclick = resume;
    $("#ok").onclick = async () => {
      const c = $("#cond").value, note = $("#note").value.trim() || null;
      const { sb } = await import("./app.js");
      await sb.from("wb_inv_items").update({ condition: c, retired: ["Sold", "Gone"].includes(c) }).eq("id", it.id);
      await sb.from("wb_inv_moves").insert({ item_id: it.id, kind: "edit", note: c + (note ? " · " + note : ""), who: S.me });
      await reloadInv(); done++; toast(`${it.name}: ${c}`); resume();
    };
    return;
  }
  // supplies
  const start = mode === "count" ? +Number(it.qty || 0) : 1;
  r.innerHTML = `<div class="scard">${head(it)}
    ${mode === "move" ? `<label class="f" style="margin-top:10px">Move to<select class="i" id="to">${locOptions(here?.id || it.location_id || "")}</select></label>`
    : `<div class="spread" style="margin-top:12px"><b>${{ in: "Adding", out: "Taking out", count: "Counted" }[mode]}</b>
        <div class="row" style="gap:6px;flex-wrap:nowrap"><button class="btn" id="minus" aria-label="Fewer" style="width:44px;padding:0;font-size:22px">−</button>
        <input class="i" id="q" type="number" inputmode="decimal" step="any" min="0" value="${start}" style="width:76px;text-align:center;font-family:var(--head);font-size:20px;font-weight:700" aria-label="Quantity">
        <button class="btn" id="plus" aria-label="More" style="width:44px;padding:0;font-size:22px">+</button></div></div>
        <label class="f" style="margin-top:8px">Unit<select class="i" id="qu">${unitChoices(it)}</select></label>`}
    ${mode === "out" ? `<label class="f" style="margin-top:10px">Used for<select class="i" id="proj">${projOptions(it.project_id || "", "Household, no project")}</select></label>` : ""}
    ${mode === "in" && !here && !it.location_id ? `<label class="f" style="margin-top:10px">Put in<select class="i" id="to">${locOptions("")}</select></label>` : ""}
    <div class="small" id="warn" style="margin-top:8px"></div>
    <div class="row" style="margin-top:10px"><button class="btn" id="again">Scan next</button><button class="btn primary grow" id="ok"></button></div></div>`;
  const q = $("#q"), ok = $("#ok"), qu = $("#qu");
  const base = it.unit || "each", packs = packsOf(it);
  const inBase = () => { const n = q ? Number(q.value) || 0 : 0; return qu ? toBase(n, qu.value, base, packs) : n; };
  if (qu) qu.onchange = () => label();
  const label = () => {
    const n = inBase();
    const typed = q ? Number(q.value) || 0 : 0, tu = qu?.value || base;
    const said = tu === base ? fmtQty(typed, base) : `${fmtQty(typed, tu)} (${fmtQty(n, base)})`;
    ok.textContent = mode === "move" ? "Move it" : mode === "count" ? `Set to ${said}` : `${mode === "in" ? "Add" : "Take out"} ${said}`;
    const after = mode === "in" ? Number(it.qty) + n : mode === "out" ? Math.max(0, Number(it.qty) - n) : n;
    const w = $("#warn");
    if (mode === "out" && n > Number(it.qty)) { w.style.color = "var(--bad)"; w.textContent = `Only ${qtyText(it)} on record. Saving sets it to 0. Do a count if the number is off.`; }
    else if (mode !== "move" && it.reorder_at != null && after <= Number(it.reorder_at)) { w.style.color = "var(--bad)"; w.textContent = `Leaves ${fmtQty(after, it.unit || "each")}, at or below the reorder point.`; }
    else w.textContent = "";
  };
  if (q) { $("#minus").onclick = () => { q.value = Math.max(0, (Number(q.value) || 0) - 1); label(); }; $("#plus").onclick = () => { q.value = (Number(q.value) || 0) + 1; label(); }; q.oninput = label; }
  label();
  $("#again").onclick = resume;
  ok.onclick = async () => {
    ok.disabled = true;
    try {
      const to = $("#to")?.value || here?.id || null;
      const tu = qu?.value || base, typed = q ? Number(q.value) || 0 : null;
      const res = await move(it, mode, q ? inBase() : null, { location: mode === "out" || mode === "count" ? null : to, project: $("#proj")?.value || null, enteredQty: tu !== base ? typed : null, enteredUnit: tu !== base ? tu : null });
      done++; navigator.vibrate?.([30, 40, 30]);
      toast(mode === "move" ? `${it.name} → ${locPath(to) || "no location"}` : `${it.name}: ${qtyText(res)} left`);
      resume();
    } catch (e) { ok.disabled = false; }
  };
}

// The units this item can be scanned in: its stock unit, its package sizes, and same-kind units.
function unitChoices(it) {
  const base = it.unit || "each", packs = packsOf(it), u = unitsFor(base, packs);
  return [`<option value="${base}">${unitName(base, 2)}</option>`, ...packs.map(p => `<option value="${p.unit}">${unitName(p.unit, 2)} of ${+p.per}</option>`), ...u.same.map(id => `<option value="${id}">${unitName(id, 2)}</option>`)].join("");
}

function head(it) {
  const P = it.kind === "property";
  return `<div class="small" style="color:var(--good);font-weight:600">${P ? "Property" : "Supply"} · ${esc(it.code)}${it.barcode ? " · " + esc(it.barcode) : ""}</div>
    <div class="stitle">${esc(it.name)}</div>
    <div class="small muted">${P ? esc([it.make, it.model, it.serial ? "SN " + it.serial : ""].filter(Boolean).join(" · ") || "No details yet") : `${esc(qtyText(it))} on hand${it.reorder_at != null ? ` · reorder at ${+Number(it.reorder_at)}` : ""}${isLow(it) ? " · low" : ""}`}${it.location_id ? " · " + esc(locPath(it.location_id)) : ""}</div>`;
}
