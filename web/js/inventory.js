// Inventory: supplies (counted) and property (one record per thing), locations, moves and put-away from orders.
import { S, $, $$, esc, mount, money2, project, colorOf, save, remove, toast, go, route, openDialog, closeDialog, sb, fmtDay, fmtWhen, today, addDays, parseDay } from "./app.js";
import { printLabels, itemUrl, locUrl } from "./labels.js";
import { unitSelect, unitName, fmtQty, packsOf, toBase, isPackage, qtyUnitHTML, wireQtyUnit, readQtyUnit, unitInfo } from "./units.js";

// ---------- data ----------
export async function reloadInv() {
  const [a, b, c] = await Promise.all([
    sb.from("wb_locations").select("*").order("sort").order("name"),
    sb.from("wb_inv_items").select("*").order("name"),
    sb.from("wb_inv_moves").select("*").order("at", { ascending: false }).limit(300)
  ]);
  const err = [a, b, c].find(r => r.error); if (err) throw err.error;
  S.locs = a.data || []; S.inv = b.data || []; S.moves = c.data || [];
}
export const loc = id => (S.locs || []).find(l => l.id === id);
export function locPath(id) {
  const out = []; let l = loc(id), n = 0;
  while (l && n++ < 6) { out.unshift(l.name); l = loc(l.parent_id); }
  return out.join(" · ");
}
export function locOptions(sel, blank = "No location") {
  const kids = p => (S.locs || []).filter(l => (l.parent_id || null) === p);
  const walk = (p, depth) => kids(p).map(l => `<option value="${l.id}" ${sel === l.id ? "selected" : ""}>${"  ".repeat(depth)}${depth ? "└ " : ""}${esc(l.name)}</option>` + walk(l.id, depth + 1)).join("");
  return `<option value="">${blank}</option>` + walk(null, 0);
}
export function projOptions(sel, blank = "No project") {
  const live = S.projects.filter(p => p.status !== "archived");
  return `<option value="">${blank}</option>` + S.spaces.map(s => { const ps = live.filter(p => p.space_id === s.id); return ps.length ? `<optgroup label="${esc(s.name)}">${ps.map(p => `<option value="${p.id}" ${sel === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</optgroup>` : ""; }).join("");
}
export const isLow = i => i.kind === "supply" && !i.retired && i.reorder_at != null && Number(i.qty) <= Number(i.reorder_at);
const num = v => { const n = Number(v); return isFinite(n) ? n : 0; };
export const qtyText = i => fmtQty(i.qty, i.unit || "each");
export const itemSpec = i => ({ code: i.code, title: i.name, sub: [i.kind === "property" && i.serial ? "SN " + i.serial : "", locPath(i.location_id)].filter(Boolean).join(" · "), url: itemUrl(i.code) });
export const locSpec = l => ({ code: l.code, title: l.name, sub: l.parent_id ? locPath(l.parent_id) : "Location", url: locUrl(l.code) });
const putAwayList = () => S.items.filter(i => !i.inv_status && ["delivered", "checked_in"].includes(S.orders.find(o => o.id === i.order_id)?.status));
export const findItem = key => (S.inv || []).find(i => i.id === key || i.code === key);

const digits = s => String(s).replace(/\D/g, "").replace(/^0+/, "");
// Turns anything the camera reads into a Workbench thing.
export function resolveCode(raw) {
  const t = String(raw || "").trim();
  const m = /#\/(i|loc)\/([^/?#\s]+)/.exec(t);
  const code = m ? decodeURIComponent(m[2]) : (/^[PSL]-\d{3,}$/i.test(t) ? t.toUpperCase() : null);
  if (code) {
    if (code.startsWith("L-")) { const l = (S.locs || []).find(x => x.code === code); return l ? { type: "loc", loc: l } : { type: "unknown", raw: t }; }
    const it = findItem(code); return it ? { type: "item", item: it } : { type: "unknown", raw: t };
  }
  const live = (S.inv || []).filter(i => !i.retired);
  let it = live.find(i => i.barcode && i.barcode === t);
  if (!it && /^\d{8,14}$/.test(t)) it = live.find(i => i.barcode && /^\d+$/.test(i.barcode) && digits(i.barcode) === digits(t));
  if (it) return { type: "item", item: it };
  const sn = live.filter(i => i.serial && i.serial.toLowerCase() === t.toLowerCase());
  if (sn.length === 1) return { type: "item", item: sn[0] };
  return { type: "unknown", raw: t };
}

export async function move(item, kind, qty, extra = {}) {
  const { data, error } = await sb.rpc("wb_inv_move", { p_item: item.id, p_kind: kind, p_qty: qty ?? null, p_location: extra.location || null, p_project: extra.project || null, p_note: extra.note || null, p_who: S.me, p_order: extra.order || null, p_entered_qty: extra.enteredQty ?? null, p_entered_unit: extra.enteredUnit || null });
  if (error) { toast("Couldn't save: " + error.message); throw error; }
  const k = S.inv.findIndex(i => i.id === item.id); if (k >= 0) S.inv[k] = data;
  reloadInv().catch(() => { });
  return data;
}

// ---------- page ----------
export function renderInventory(params) {
  if (!S.inv) { reloadInv().then(() => renderInventory(params)).catch(e => mount(`<div class="empty">Couldn't load inventory: ${esc(e.message)}</div>`, "#/inv")); return; }
  const tab = params.get("t") || "supplies", locF = params.get("loc") || "", low = params.get("low") === "1";
  const q = (params.get("q") || "").toLowerCase();
  const locObj = locF ? (S.locs.find(l => l.id === locF || l.code === locF)) : null;
  const under = id => { const ids = new Set([id]); let grew = true; while (grew) { grew = false; for (const l of S.locs) if (l.parent_id && ids.has(l.parent_id) && !ids.has(l.id)) { ids.add(l.id); grew = true; } } return ids; };
  const inLoc = locObj ? under(locObj.id) : null;
  const live = S.inv.filter(i => !i.retired);
  const sup = live.filter(i => i.kind === "supply"), prop = live.filter(i => i.kind === "property");
  const lows = sup.filter(isLow);
  const pa = putAwayList();
  const t0 = today(), soon = addDays(t0, 60);
  const ending = prop.filter(i => i.warranty_until && parseDay(i.warranty_until) >= t0 && parseDay(i.warranty_until) <= soon);
  const value = prop.reduce((s, i) => s + num(i.value ?? i.price), 0);
  const monthStart = new Date(t0.getFullYear(), t0.getMonth(), 1);
  const usedMonth = S.moves.filter(m => m.kind === "out" && new Date(m.at) >= monthStart).reduce((s, m) => s + Math.abs(num(m.qty)) * num(m.unit_cost), 0);
  const usedProj = new Set(S.moves.filter(m => m.kind === "out" && m.project_id && new Date(m.at) >= monthStart).map(m => m.project_id)).size;
  let list = (tab === "property" ? prop : sup);
  if (inLoc) list = list.filter(i => inLoc.has(i.location_id));
  if (low && tab === "supplies") list = list.filter(isLow);
  if (q) list = list.filter(i => [i.name, i.code, i.barcode, i.serial, i.model, i.make, locPath(i.location_id)].some(v => String(v || "").toLowerCase().includes(q)));
  const link = o => { const p = new URLSearchParams({ t: tab, ...(locF ? { loc: locF } : {}), ...(low ? { low: "1" } : {}), ...(q ? { q } : {}), ...o }); [...p.keys()].forEach(k => { if (p.get(k) === "") p.delete(k); }); return "#/inv?" + p.toString(); };
  const count = id => { const ids = under(id); return live.filter(i => ids.has(i.location_id)).length; };
  const tree = (p, d) => S.locs.filter(l => (l.parent_id || null) === p).map(l => `<div class="mrow" style="padding-left:${d * 16}px"><a href="${link({ loc: l.id })}" style="${locObj?.id === l.id ? "font-weight:700" : d ? "" : "font-weight:600"};color:var(--ink);text-decoration:none">${esc(l.name)}</a><span class="row" style="gap:6px"><span class="muted small">${count(l.id)}</span><button class="btn ghost sm" data-locedit="${l.id}" aria-label="Edit ${esc(l.name)}">Edit</button></span></div>` + tree(l.id, d + 1)).join("");

  const supRows = list.map(i => {
    const max = Math.max(num(i.reorder_at) * 3, num(i.qty), 1); const lw = isLow(i);
    const lastOut = S.moves.find(m => m.item_id === i.id && m.kind === "out" && m.project_id);
    const pj = project(lastOut?.project_id || i.project_id);
    return `<tr><td><a href="#/i/${esc(i.code)}" style="font-weight:500;color:var(--ink)">${esc(i.name)}</a><div class="small muted">${esc(i.code)}${i.barcode ? " · " + esc(i.barcode) : ""}</div></td>
      <td class="small">${esc(locPath(i.location_id) || "—")}</td>
      <td style="min-width:130px"><div style="font-weight:600;color:${lw ? "var(--bad)" : "inherit"}">${esc(qtyText(i))}</div><div class="bar" style="margin-top:5px"><i style="width:${Math.min(100, Math.round(num(i.qty) / max * 100))}%;background:${lw ? "#D9736A" : "var(--biz)"}"></i></div>${i.reorder_at != null ? `<div class="tiny muted" style="margin-top:3px">Reorder at ${+num(i.reorder_at)}</div>` : ""}</td>
      <td class="small">${pj ? `<span class="row" style="gap:6px"><span class="dot" style="width:8px;height:8px;background:${colorOf(pj)}"></span>${esc(pj.name)}</span>` : '<span class="muted">—</span>'}</td>
      <td style="text-align:right;white-space:nowrap"><button class="btn sm" data-use="${i.id}">Use</button> <button class="btn sm" data-add="${i.id}">Add</button></td></tr>`;
  }).join("");
  const propRows = list.map(i => `<tr><td style="width:64px">${(i.photos || []).length ? `<span class="pill p-plain">${i.photos.length} photo${i.photos.length === 1 ? "" : "s"}</span>` : '<span class="tiny muted">no photo</span>'}</td>
      <td><a href="#/i/${esc(i.code)}" style="font-weight:500;color:var(--ink)">${esc(i.name)}</a><div class="small muted">${esc([i.make, i.model].filter(Boolean).join(" "))}</div></td>
      <td><div class="small" style="font-family:ui-monospace,Menlo,monospace">${i.serial ? esc(i.serial) : '<span style="color:#A14A10">Add serial</span>'}</div><div class="small muted">${esc(i.code)}${i.condition && i.condition !== "In use" ? " · " + esc(i.condition) : ""}</div></td>
      <td class="small">${esc(locPath(i.location_id) || "—")}</td>
      <td class="small" style="text-align:right;color:${ending.includes(i) ? "var(--bad)" : "inherit"};font-weight:${ending.includes(i) ? 600 : 400}">${i.warranty_until ? fmtDay(i.warranty_until, { month: "short", year: "numeric" }) : '<span class="muted">—</span>'}</td></tr>`).join("");

  mount(`
  <header class="spread" style="align-items:flex-end">
    <div><h1>Inventory</h1><p style="margin:6px 0 0;color:var(--ink2)">Supplies are counted. Property is tracked one by one, with serials and photos.</p></div>
    <div class="row"><button class="btn" id="newLoc">+ Location</button><button class="btn" id="newItem">+ Add item</button><a class="btn primary" href="#/scan">Scan</a></div>
  </header>
  <section class="stats">
    <div class="card stat"><div class="l">Supplies tracked</div><div class="v">${sup.length}</div><div class="s">in ${S.locs.length} location${S.locs.length === 1 ? "" : "s"}</div></div>
    <div class="card stat"><div class="l">Below reorder point</div><div class="v" style="color:${lows.length ? "#A14A10" : "inherit"}">${lows.length}</div><div class="s">${lows.length ? `<a href="#/inv?t=supplies&low=1">see them</a>` : "all stocked"}</div></div>
    <div class="card stat"><div class="l">Property items</div><div class="v">${prop.length}</div><div class="s">${money2(value).replace(".00", "")} recorded</div></div>
    <div class="card stat"><div class="l">Warranties ending</div><div class="v" style="color:${ending.length ? "var(--bad)" : "inherit"}">${ending.length}</div><div class="s">within 60 days</div></div>
    <div class="card stat"><div class="l">Used this month</div><div class="v">${money2(usedMonth).replace(".00", "")}</div><div class="s">${usedProj} project${usedProj === 1 ? "" : "s"}</div></div>
  </section>
  ${pa.length ? `<section class="card" style="background:var(--info-bg);border-color:#CADBEC" aria-label="Put away">
    <div class="spread"><h2>Put away · ${pa.length} from received orders</h2><button class="btn sm" id="skipOld">Skip everything older than 30 days</button></div>
    <p class="small" style="margin:6px 0 0;color:var(--ink2)">Name, quantity and price come from the order. Pick where it goes, and whether it's a supply or property.</p>
    ${pa.slice(0, 10).map(i => { const o = S.orders.find(x => x.id === i.order_id) || {};
      return `<div class="nrow" style="border-color:#D7E3EF"><div class="grow" style="min-width:220px"><div style="font-weight:500">${esc(i.name)}${i.is_category ? '<span class="cat">category</span>' : ""}</div><div class="small" style="color:var(--ink2)">${esc(o.store || "")} · ${esc(o.ordered_by || "")} · qty ${+num(i.qty) || 1}${i.price != null ? " · " + money2(i.price) + " each" : ""} · ${fmtDay((o.delivered_at || o.ordered_at || o.created_at || "").slice(0, 10))}</div></div>
        <button class="btn primary sm" data-pa="${i.id}">Put away</button><button class="btn sm" data-skip="${i.id}">Not inventory</button></div>`; }).join("")}
    ${pa.length > 10 ? `<div class="small muted" style="padding-top:8px">${pa.length - 10} more after these.</div>` : ""}
  </section>` : ""}
  <div class="pgrid">
    <section class="mainc card" style="padding:8px 20px 14px">
      <div class="spread" style="padding:10px 0">
        <div class="seg"><button class="${tab === "supplies" ? "on" : ""}" data-tab="supplies">Supplies · ${sup.length}</button><button class="${tab === "property" ? "on" : ""}" data-tab="property">Property · ${prop.length}</button></div>
        <div class="row">
          ${tab === "supplies" ? `<button class="btn sm ${low ? "primary" : ""}" id="lowF">${low ? "Showing low only" : "Low only"}</button>` : ""}
          ${locObj ? `<a class="btn sm" href="${link({ loc: "" })}">${esc(locObj.name)} ×</a>` : ""}
          <input class="i" id="q" type="search" placeholder="Search name, code, serial" value="${esc(q)}" style="width:220px;height:36px" aria-label="Search inventory">
          <button class="btn sm" id="printList" ${list.length ? "" : "disabled"}>Print ${list.length} label${list.length === 1 ? "" : "s"}</button>
        </div>
      </div>
      ${list.length ? `<div class="scroll-x"><table class="t" style="min-width:680px">
        ${tab === "supplies" ? `<thead><tr><th>Item</th><th>Location</th><th>On hand</th><th>Last used for</th><th></th></tr></thead><tbody>${supRows}</tbody>`
        : `<thead><tr><th>Photos</th><th>Item · model</th><th>Serial · tag</th><th>Location</th><th style="text-align:right">Warranty</th></tr></thead><tbody>${propRows}</tbody>`}
      </table></div>` : `<div class="empty" style="margin:10px 0">${(tab === "supplies" ? sup : prop).length ? "Nothing matches." : tab === "supplies" ? "No supplies yet. Put away something from an order, scan a barcode, or press + Add item." : "No property yet. Put away something you bought, or press + Add item and choose Property."}</div>`}
    </section>
    <aside class="aside">
      <div class="card"><div class="spread"><h2 style="font-size:16px">Locations</h2><button class="btn sm" id="printLocs" ${S.locs.length ? "" : "disabled"}>Print labels</button></div>
        <p class="small muted" style="margin:4px 0 6px">Stick a label on each bin and shelf. Scan it first, then scan what goes in.</p>
        ${S.locs.length ? tree(null, 0) : `<div class="small muted" style="padding:8px 0">No locations yet. Add rooms first, then bins and shelves inside them.</div>`}
      </div>
      ${lows.length ? `<div class="card" style="background:var(--ink);color:#EDEAE3;border-color:var(--ink)"><div class="small" style="color:#A9A49A">Low on supplies</div>
        <div style="font-family:var(--head);font-size:18px;font-weight:600;margin-top:4px">${lows.length} below reorder point</div>
        ${lows.slice(0, 5).map(i => `<div class="mrow" style="border-color:#34322E"><a href="#/i/${esc(i.code)}" style="color:#fff">${esc(i.name)}</a><span style="color:#E6B48A">${esc(qtyText(i))}</span></div>`).join("")}
        <div class="small" style="color:#C9C5BC;margin-top:8px">Reorder from the item page. The new order comes back here to put away.</div></div>` : ""}
      <div class="card"><h2 style="font-size:16px;margin-bottom:6px">Recent moves</h2>
        ${S.moves.slice(0, 8).map(moveRow).join("") || `<div class="small muted">Nothing yet.</div>`}
      </div>
    </aside>
  </div>`, "#/inv", main => {
    $$("[data-tab]", main).forEach(b => b.onclick = () => go(link({ t: b.dataset.tab, low: "" })));
    const lf = $("#lowF", main); if (lf) lf.onclick = () => go(link({ low: low ? "" : "1" }));
    let qt; $("#q", main).oninput = e => { clearTimeout(qt); qt = setTimeout(() => { const v = e.target.value; history.replaceState(null, "", link({ q: v })); renderInventory(new URLSearchParams(location.hash.split("?")[1] || "")); const box = $("#q"); box.focus(); box.setSelectionRange(v.length, v.length); }, 300); };
    $("#newItem", main).onclick = () => itemDialog({ kind: tab === "property" ? "property" : "supply", location_id: locObj?.id });
    $("#newLoc", main).onclick = () => locDialog({ parent_id: locObj?.id || null });
    $$("[data-locedit]", main).forEach(b => b.onclick = () => locDialog(loc(b.dataset.locedit)));
    $$("[data-use]", main).forEach(b => b.onclick = () => stockDialog(findItem(b.dataset.use), "out"));
    $$("[data-add]", main).forEach(b => b.onclick = () => stockDialog(findItem(b.dataset.add), "in"));
    $$("[data-pa]", main).forEach(b => b.onclick = () => putAwayDialog(S.items.find(i => i.id === b.dataset.pa)));
    $$("[data-skip]", main).forEach(b => b.onclick = async () => { await skipItems([b.dataset.skip]); });
    const so = $("#skipOld", main); if (so) so.onclick = async () => {
      const cut = addDays(today(), -30);
      const ids = pa.filter(i => { const o = S.orders.find(x => x.id === i.order_id); return new Date(o?.delivered_at || o?.ordered_at || o?.created_at) < cut; }).map(i => i.id);
      if (!ids.length) { toast("Nothing older than 30 days"); return; }
      if (!confirm(`Skip ${ids.length} older item${ids.length === 1 ? "" : "s"}? You can still add them by hand later.`)) return;
      await skipItems(ids);
    };
    $("#printList", main).onclick = () => printLabels(list.map(itemSpec));
    const pl = $("#printLocs", main); if (pl) pl.onclick = () => printLabels((locObj ? S.locs.filter(l => inLoc.has(l.id)) : S.locs).map(locSpec));
  });
}

async function skipItems(ids) {
  const { error } = await sb.from("wb_order_items").update({ inv_status: "skipped" }).in("id", ids);
  if (error) { toast("Couldn't save: " + error.message); return; }
  ids.forEach(id => { const i = S.items.find(x => x.id === id); if (i) i.inv_status = "skipped"; });
  route();
}

export function moveRow(m) {
  const it = (S.inv || []).find(i => i.id === m.item_id);
  const K = { in: ["In", "var(--good)"], out: ["Out", "var(--bad)"], count: ["Count", "var(--ink2)"], move: ["Move", "var(--link)"], create: ["New", "var(--good)"], edit: ["Edit", "var(--ink2)"] }[m.kind] || [m.kind, "inherit"];
  const what = m.kind === "move" ? `→ ${esc(locPath(m.to_location) || "no location")}` : m.kind === "count" ? `counted ${+num(m.qty_after)} (${num(m.qty) >= 0 ? "+" : ""}${+num(m.qty)})` : m.qty != null ? (m.entered_unit && m.entered_unit !== it?.unit ? `${esc(fmtQty(m.entered_qty, m.entered_unit))} (${esc(fmtQty(Math.abs(num(m.qty)), it?.unit))})` : esc(fmtQty(Math.abs(num(m.qty)), it?.unit))) : "";
  const pj = project(m.project_id);
  return `<div class="mrow" style="justify-content:flex-start;gap:10px;align-items:flex-start"><span style="width:44px;flex:none;font-weight:600;color:${K[1]}">${K[0]}</span>
    <span class="grow">${it ? `<a href="#/i/${esc(it.code)}" style="color:var(--ink)">${esc(it.name)}</a>` : "Removed item"} ${what}<span class="small muted" style="display:block">${esc(m.who || "")}${pj ? " · " + esc(pj.name) : ""}${m.note ? " · " + esc(m.note) : ""} · ${fmtWhen(m.at)}</span></span></div>`;
}

// ---------- dialogs ----------
export function locDialog(l = {}) {
  const isNew = !l.id;
  openDialog(`<form id="lf"><div class="dh"><h2>${isNew ? "New location" : "Edit location"}</h2><button type="button" class="x" data-close aria-label="Close">×</button></div>
    <div class="db">
      <label class="f">Name<input class="i" name="name" required value="${esc(l.name || "")}" placeholder="Craft room, Bin 3, Garage shelf A"></label>
      <label class="f">Inside<select class="i" name="parent">${locOptions(l.parent_id || "", "Top level (a room or area)")}</select></label>
      <label class="f">Notes<input class="i" name="notes" value="${esc(l.notes || "")}"></label>
      ${l.code ? `<div class="small muted">Label code ${esc(l.code)}</div>` : ""}
    </div>
    <div class="df">${isNew ? "<span></span>" : `<button type="button" class="btn danger" id="ldel">Delete</button>`}<div class="row">${isNew ? "" : `<button type="button" class="btn" id="lpr">Print label</button>`}<button class="btn primary">Save</button></div></div></form>`, d => {
    $("#lf", d).onsubmit = async e => {
      e.preventDefault(); const f = e.target.elements;
      if (l.id && f.parent.value === l.id) { toast("A location can't be inside itself"); return; }
      const row = await save("wb_locations", { ...(l.id ? { id: l.id } : {}), name: f.name.value.trim(), parent_id: f.parent.value || null, notes: f.notes.value.trim() || null });
      await reloadInv(); d.close(); toast(isNew ? "Location added" : "Saved"); route();
      if (isNew && confirm("Print a label for " + row.name + " now?")) printLabels([locSpec(row)]);
    };
    const pr = $("#lpr", d); if (pr) pr.onclick = () => { d.close(); printLabels([locSpec(l)]); };
    const del = $("#ldel", d); if (del) del.onclick = async () => { if (!confirm(`Delete ${l.name}? Items in it keep their records but lose this location.`)) return; await remove("wb_locations", l.id); await reloadInv(); d.close(); route(); };
  });
}

const PROP_FIELDS = `
  <div class="row"><label class="f grow">Make<input class="i" name="make"></label><label class="f grow">Model number<span class="row" style="gap:6px;flex-wrap:nowrap"><input class="i" name="model"><button type="button" class="btn sm" data-scanto="model" aria-label="Scan model number">Scan</button></span></label></div>
  <label class="f">Serial number<span class="row" style="gap:6px;flex-wrap:nowrap"><input class="i" name="serial" style="font-family:ui-monospace,Menlo,monospace"><button type="button" class="btn sm" data-scanto="serial" aria-label="Scan serial number">Scan</button></span></label>
  <div class="row"><label class="f grow">Owner<input class="i" name="owner"></label><label class="f grow">Condition<select class="i" name="condition">${["In use", "Spare", "Lent out", "Broken", "Sold", "Gone"].map(c => `<option>${c}</option>`).join("")}</select></label></div>
  <div class="row"><label class="f grow">Bought<input class="i" type="date" name="bought_on"></label><label class="f grow">Price<input class="i" type="number" step="0.01" name="price"></label></div>
  <div class="row"><label class="f grow">Warranty ends<input class="i" type="date" name="warranty_until"></label><label class="f grow">Value now<input class="i" type="number" step="0.01" name="value" placeholder="defaults to price"></label></div>
  <label class="f">Inside another item<select class="i" name="parent"><option value="">No</option></select></label>`;
const PACK_OPTS = (sel = "") => ["pack", "box", "case", "bag", "bundle", "kit", "carton", "roll", "spool", "bottle", "can", "tube", "cartridge", "pallet"].map(u => `<option value="${u}" ${u === sel ? "selected" : ""}>${u}</option>`).join("");
const SUP_FIELDS = () => `
  <div class="row"><label class="f grow">Stock unit<span class="small muted" style="font-weight:400">What you count it in</span>${unitSelect("unit", "each")}</label><label class="f grow">On hand<span class="small muted" style="font-weight:400">in the stock unit</span><input class="i" type="number" step="any" name="qty" value="0"></label></div>
  <div class="row" style="align-items:center"><span class="small">Package size, optional: 1</span><select class="i" name="pk_u" style="width:auto"><option value="">none</option>${PACK_OPTS()}</select><span class="small">=</span><input class="i" type="number" step="any" min="0" name="pk_per" style="width:100px" aria-label="Stock units per package"><span class="small muted" data-pkbase>each</span></div>
  <div class="row"><label class="f grow">Reorder when at or below<input class="i" type="number" step="any" name="reorder_at"></label><label class="f grow">Cost each<input class="i" type="number" step="0.0001" name="unit_cost"></label></div>
  <label class="f">Reorder link<input class="i" type="url" name="reorder_url" placeholder="https://… (optional)"></label>
  <label class="f">Usually used for<select class="i" name="project">${projOptions("", "No project")}</select></label>`;

// Create an item. prefill may hold any column; onDone(item) runs after save.
export function itemDialog(pre = {}, onDone) {
  let kind = pre.kind || "supply";
  const d = openDialog(`<form id="itf"><div class="dh"><h2>Add item</h2><button type="button" class="x" data-close aria-label="Close">×</button></div>
    <div class="db">
      <div class="seg" role="radiogroup" aria-label="Kind"><button type="button" data-k="supply">Supply · counted</button><button type="button" data-k="property">Property · one thing</button></div>
      <label class="f">Name<input class="i" name="name" required value="${esc(pre.name || "")}"></label>
      <div class="row"><label class="f grow">Location<select class="i" name="loc">${locOptions(pre.location_id || "")}</select></label>
        <label class="f grow">Store barcode (UPC)<span class="row" style="gap:6px;flex-wrap:nowrap"><input class="i" name="barcode" value="${esc(pre.barcode || "")}" inputmode="numeric"><button type="button" class="btn sm" data-scanto="barcode" aria-label="Scan barcode">Scan</button></span></label></div>
      <div id="kf"></div>
      <label class="f">Notes<textarea class="i" name="notes" rows="2"></textarea></label>
    </div>
    <div class="df"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Add</button></div></form>`, dd => {
    const paint = () => {
      $$("[data-k]", dd).forEach(b => b.classList.toggle("on", b.dataset.k === kind));
      $("#kf", dd).innerHTML = kind === "property" ? PROP_FIELDS : SUP_FIELDS();
      const f = $("#itf", dd).elements;
      if (kind === "property") {
        f.parent.innerHTML = `<option value="">No</option>` + S.inv.filter(i => i.kind === "property" && !i.retired).map(i => `<option value="${i.id}">${esc(i.name)} (${esc(i.code)})</option>`).join("");
        ["make", "model", "serial", "owner", "bought_on", "price", "warranty_until"].forEach(k => { if (pre[k] != null) f[k].value = pre[k]; });
        if (!f.owner.value) f.owner.value = S.me || "";
      } else {
        ["qty", "unit", "reorder_at", "unit_cost"].forEach(k => { if (pre[k] != null) f[k].value = pre[k]; });
        const pb = () => { $("[data-pkbase]", dd).textContent = unitName(f.unit.value, 2); }; f.unit.onchange = pb; pb();
        if (pre.project_id) f.project.value = pre.project_id;
      }
      wireScanTo(dd);
    };
    $$("[data-k]", dd).forEach(b => b.onclick = () => { kind = b.dataset.k; paint(); });
    paint();
    $("#itf", dd).onsubmit = async e => {
      e.preventDefault(); const f = e.target.elements; const v = k => f[k]?.value?.trim() || null; const n = k => f[k]?.value === "" || f[k] == null ? null : Number(f[k].value);
      const row = { kind, name: v("name"), location_id: v("loc"), barcode: v("barcode"), notes: v("notes"), order_id: pre.order_id || null, order_item_id: pre.order_item_id || null };
      if (kind === "property") Object.assign(row, { make: v("make"), model: v("model"), serial: v("serial"), owner: v("owner"), condition: v("condition"), bought_on: v("bought_on"), price: n("price"), warranty_until: v("warranty_until"), value: n("value"), parent_id: v("parent"), qty: 1, unit: "each" });
      else Object.assign(row, { qty: n("qty") || 0, unit: v("unit") || "each", reorder_at: n("reorder_at"), unit_cost: n("unit_cost"), reorder_url: v("reorder_url"), project_id: v("project"),
        pack_sizes: v("pk_u") && n("pk_per") > 0 ? [{ unit: v("pk_u"), per: n("pk_per") }] : [] });
      const it = await save("wb_inv_items", row);
      await sb.from("wb_inv_moves").insert({ item_id: it.id, kind: "create", qty: it.qty, qty_after: it.qty, unit_cost: it.unit_cost, to_location: it.location_id, order_id: it.order_id, who: S.me });
      await reloadInv(); dd.close(); toast(`Added ${it.name} · ${it.code}`);
      if (onDone) onDone(it); else go("#/i/" + it.code);
    };
  });
  return d;
}

// "Scan" buttons next to fields read one code into that field.
export function wireScanTo(root) {
  $$("[data-scanto]", root).forEach(b => b.onclick = () => scanOnce(b.dataset.scanto === "serial" ? "Scan the serial number barcode" : b.dataset.scanto === "model" ? "Scan the model number barcode" : "Scan the item's barcode", code => {
    const inp = root.querySelector(`[name="${b.dataset.scanto}"]`); if (inp) { inp.value = code; inp.dispatchEvent(new Event("input")); }
  }));
}

// A small camera overlay that returns the first code it reads. Sits above any open dialog.
export async function scanOnce(title, onCode) {
  const { startScanner } = await import("./scanner.js");
  const ov = document.createElement("dialog");
  ov.className = "scanov";
  ov.innerHTML = `<div class="scanbox"><div class="spread"><b>${esc(title)}</b><button class="x" aria-label="Close scanner" style="color:#fff">×</button></div>
    <video playsinline muted></video><div class="small sstat" style="color:#D8D3C9">Starting camera…</div>
    <form class="row" style="flex-wrap:nowrap"><input class="i" placeholder="Or type it" aria-label="Type the code"><button class="btn">Use</button></form></div>`;
  document.body.appendChild(ov); ov.showModal();
  let sc;
  const close = () => { sc?.stop(); ov.close(); ov.remove(); };
  ov.addEventListener("cancel", () => { sc?.stop(); setTimeout(() => ov.remove(), 0); });
  $(".x", ov).onclick = close;
  $("form", ov).onsubmit = e => { e.preventDefault(); const v = $("input", ov).value.trim(); if (v) { close(); onCode(v); } };
  try { sc = await startScanner($("video", ov), code => { close(); onCode(code); }, s => { const el = $(".sstat", ov); if (el) el.textContent = s; }); } catch (e) { }
}

// In / out / count / move from the desktop page.
export function stockDialog(item, kind) {
  if (!item) return;
  const T = { in: "Add stock", out: "Use up", count: "Count", move: "Move" }[kind];
  openDialog(`<form id="sf"><div class="dh"><h2>${T}: ${esc(item.name)}</h2><button type="button" class="x" data-close aria-label="Close">×</button></div>
    <div class="db">
      <div class="small muted">${esc(qtyText(item))} on hand · ${esc(locPath(item.location_id) || "no location")}</div>
      ${kind !== "move" ? qtyUnitHTML({ prefix: "sq", base: item.unit || "each", packs: packsOf(item), qty: kind === "count" ? +num(item.qty) : 1, label: kind === "count" ? "Counted" : "How many" }) : ""}
      ${kind === "out" ? `<label class="f">Used for<select class="i" name="project">${projOptions(item.project_id || "", "Household, no project")}</select></label>` : ""}
      ${kind === "move" || kind === "in" ? `<label class="f">${kind === "move" ? "Move to" : "Put in"}<select class="i" name="loc">${locOptions(item.location_id || "")}</select></label>` : ""}
      <label class="f">Note<input class="i" name="note"></label>
    </div>
    <div class="df"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">${T}</button></div></form>`, d => {
    const qo = { prefix: "sq", base: item.unit || "each", packs: packsOf(item) };
    wireQtyUnit(d, qo);
    $("#sf", d).onsubmit = async e => {
      e.preventDefault(); const f = e.target.elements;
      const q = kind !== "move" ? readQtyUnit(d, qo) : null;
      if (q && q.base == null) { toast(`How many ${unitName(qo.base, 2)} are in one ${q.unit}?`); return; }
      if (q?.newPack) await save("wb_inv_items", { id: item.id, pack_sizes: [...packsOf(item), q.newPack] });
      const r = await move(item, kind, q ? q.base : null, { project: f.project?.value || null, location: f.loc?.value || null, note: f.note.value.trim() || null, enteredQty: q && q.unit !== qo.base ? q.qty : null, enteredUnit: q && q.unit !== qo.base ? q.unit : null });
      d.close(); toast(`${item.name}: ${qtyText(r)} on hand`); await reloadInv(); route();
    };
  });
}

// Turn a received order line into inventory.
export function putAwayDialog(oi) {
  if (!oi) return;
  const o = S.orders.find(x => x.id === oi.order_id) || {};
  const qty = Number(oi.qty) || 1;
  const supplies = S.inv.filter(i => i.kind === "supply" && !i.retired);
  const match = supplies.find(i => i.name.toLowerCase() === oi.name.toLowerCase());
  let kind = "supply", qo = null;
  // "150 Sets Metal Snap Buttons" -> stock unit set, 1 pack = 150 set
  const gm = /\b(\d{2,5})\s*(?:-?\s*)(sets?|pcs|pieces?|pc|sheets?|pairs?|count|ct)\b/i.exec(oi.name);
  const gu = gm ? ({ set: "set", sets: "set", pcs: "piece", pc: "piece", piece: "piece", pieces: "piece", sheet: "sheet", sheets: "sheet", pair: "pair", pairs: "pair", count: "each", ct: "each" })[gm[2].toLowerCase()] : null;
  const guess = gm ? { base: gu, pack: "pack", per: Number(gm[1]) } : { base: match?.unit || "each" };
  openDialog(`<form id="pf"><div class="dh"><h2>Put away</h2><button type="button" class="x" data-close aria-label="Close">×</button></div>
    <div class="db">
      <div class="small muted">${esc(o.store || "")} order ${esc(o.order_number || "")} · ${esc(o.ordered_by || "")}</div>
      <label class="f">Name${oi.is_category ? ' <span class="small muted" style="font-weight:400">Amazon only sent a category. Type the real name.</span>' : ""}<input class="i" name="name" required value="${esc(oi.name)}"></label>
      <div class="seg" role="radiogroup" aria-label="Kind"><button type="button" data-k="supply">Supply · counted</button><button type="button" data-k="property">Property · one record each</button></div>
      <div id="pk"></div>
      <label class="f">Goes to<select class="i" name="loc">${locOptions(match?.location_id || "", "Pick a location…")}</select></label>
      ${S.locs.length ? "" : `<div class="small" style="color:#A14A10">No locations yet. You can save without one, or add rooms and bins on the Inventory page first.</div>`}
    </div>
    <div class="df"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" id="pgo">Put away</button></div></form>`, d => {
    const paint = () => {
      $$("[data-k]", d).forEach(b => b.classList.toggle("on", b.dataset.k === kind));
      $("#pk", d).innerHTML = kind === "supply"
        ? `<label class="f">Add to<select class="i" name="into"><option value="">A new supply</option>${supplies.map(i => `<option value="${i.id}" ${match?.id === i.id ? "selected" : ""}>${esc(i.name)} · ${esc(qtyText(i))}</option>`).join("")}</select></label>
           <label class="f" id="baseRow">Stock unit<span class="small muted" style="font-weight:400">What you'll count it in once it's open</span>${unitSelect("sunit", guess.base)}</label>
           <div id="quBox"></div>
           <label class="f">Reorder when at or below <span class="small muted" style="font-weight:400" id="roUnit"></span><input class="i" name="reorder_at" type="number" step="any" value="${match?.reorder_at ?? ""}"></label>`
        : `<div class="small">${qty > 1 ? `Makes <b>${qty} records</b>, one per unit, each with its own tag. Add each serial after.` : "Makes one record. Add the serial, model and photos after."}</div>`;
      if (kind === "supply") {
        const f = $("#pf", d).elements;
        const quPaint = () => {
          const it = f.into.value ? findItem(f.into.value) : null;
          $("#baseRow", d).style.display = it ? "none" : "";
          const base = it ? (it.unit || "each") : f.sunit.value;
          const packs = it ? packsOf(it) : (guess.per && base === guess.base ? [{ unit: guess.pack, per: guess.per }] : []);
          qo = { prefix: "pa", base, packs };
          $("#quBox", d).innerHTML = qtyUnitHTML({ ...qo, qty, unit: oi.unit && oi.unit !== "each" ? oi.unit : (packs[0]?.unit || base), label: "How many came" });
          wireQtyUnit(d, qo);
          $("#roUnit", d).textContent = "(" + unitName(base, 2) + ")";
          if (it && f.reorder_at.value === "" && it.reorder_at != null) f.reorder_at.value = it.reorder_at;
        };
        f.into.onchange = quPaint; f.sunit.onchange = quPaint; quPaint();
      }
    };
    $$("[data-k]", d).forEach(b => b.onclick = () => { kind = b.dataset.k; paint(); });
    paint();
    $("#pf", d).onsubmit = async e => {
      e.preventDefault(); const f = e.target.elements; const btn = $("#pgo", d); btn.disabled = true;
      try {
        const name = f.name.value.trim(), location_id = f.loc.value || null;
        const bought = (o.ordered_at || o.created_at || "").slice(0, 10) || null;
        const made = [];
        if (kind === "supply") {
          const q = readQtyUnit(d, qo);
          if (!q || q.base == null || q.base <= 0) { toast(q && q.base == null ? `How many ${unitName(qo.base, 2)} are in one ${q.unit}?` : "Enter how many came"); btn.disabled = false; return; }
          const n = q.base;
          // Order price is per order line unit; spread the line total over the stock units that came.
          const each = oi.price != null ? Math.round(Number(oi.price) * qty / n * 10000) / 10000 : null;
          const entered = q.unit !== qo.base ? { enteredQty: q.qty, enteredUnit: q.unit } : {};
          let it = f.into.value ? findItem(f.into.value) : null;
          if (it) {
            await save("wb_inv_items", { id: it.id, ...(each != null ? { unit_cost: each } : {}), ...(q.newPack ? { pack_sizes: [...packsOf(it), q.newPack] } : {}), ...(f.reorder_at.value !== "" ? { reorder_at: Number(f.reorder_at.value) } : {}) });
            it = await move(it, "in", n, { location: location_id, order: o.id, note: "From order " + (o.order_number || ""), ...entered });
          } else {
            it = await save("wb_inv_items", { kind, name, qty: n, unit: qo.base, pack_sizes: q.newPack ? [...qo.packs, q.newPack] : qo.packs, unit_cost: each, reorder_at: f.reorder_at.value === "" ? null : Number(f.reorder_at.value), location_id, order_id: o.id, order_item_id: oi.id, project_id: oi.project_id || null });
            await sb.from("wb_inv_moves").insert({ item_id: it.id, kind: "create", qty: n, qty_after: n, unit_cost: each, to_location: location_id, order_id: o.id, who: S.me, note: "From order " + (o.order_number || ""), entered_qty: entered.enteredQty ?? null, entered_unit: entered.enteredUnit || null });
          }
          made.push(it);
        } else {
          for (let k = 0; k < qty; k++) {
            const it = await save("wb_inv_items", { kind, name: qty > 1 ? `${name} #${k + 1}` : name, qty: 1, unit: "each", location_id, order_id: o.id, order_item_id: oi.id, project_id: oi.project_id || null, bought_on: bought, price: oi.price, value: oi.price, owner: o.ordered_by || S.me });
            await sb.from("wb_inv_moves").insert({ item_id: it.id, kind: "create", qty: 1, qty_after: 1, to_location: location_id, order_id: o.id, who: S.me, note: "From order " + (o.order_number || "") });
            made.push(it);
          }
        }
        await sb.from("wb_order_items").update({ inv_status: "stocked", ...(oi.is_category && name !== oi.name ? { name, is_category: false } : {}) }).eq("id", oi.id);
        oi.inv_status = "stocked";
        await reloadInv(); d.close();
        toast(kind === "supply" ? `${made[0].name}: ${qtyText(made[0])} on hand` : `Added ${made.length} item${made.length === 1 ? "" : "s"}`);
        if (kind === "property") { if (confirm(`Print ${made.length} tag${made.length === 1 ? "" : "s"} now?`)) printLabels(made.map(itemSpec)); go("#/i/" + made[0].code); }
        else route();
      } catch (err) { btn.disabled = false; }
    };
  });
}

// ---------- one item ----------
export async function renderItem(key) {
  if (!S.inv) { try { await reloadInv(); } catch (e) { mount(`<div class="empty">Couldn't load: ${esc(e.message)}</div>`, "#/inv"); return; } }
  const it = findItem(decodeURIComponent(key || ""));
  if (!it) { mount(`<div class="crumbs"><a href="#/inv">Inventory</a></div><div class="empty">No item with the code ${esc(key)}. It may have been deleted.</div>`, "#/inv"); return; }
  const P = it.kind === "property";
  const o = S.orders.find(x => x.id === it.order_id);
  const parent = findItem(it.parent_id), kids = S.inv.filter(i => i.parent_id === it.id);
  const hist = S.moves.filter(m => m.item_id === it.id);
  const used = hist.filter(m => m.kind === "out").reduce((s, m) => s + Math.abs(num(m.qty)), 0);
  const F = (label, name, val, type = "text", extra = "") => `<label class="f">${label}<input class="i" name="${name}" type="${type}" value="${esc(val ?? "")}" ${extra}></label>`;
  mount(`
  <div class="crumbs"><a href="#/inv">Inventory</a> / ${P ? "Property" : "Supplies"}${it.location_id ? ` / <a href="#/inv?t=${P ? "property" : "supplies"}&loc=${it.location_id}">${esc(locPath(it.location_id))}</a>` : ""}</div>
  <header class="spread" style="align-items:flex-end">
    <div><div class="row" style="gap:8px;margin-bottom:6px"><span class="pill ${P ? "p-info" : "p-good"}">${P ? "Property" : "Supply"}</span><span class="small muted" style="font-family:ui-monospace,Menlo,monospace">${esc(it.code)}</span>${it.retired ? '<span class="pill p-plain">Retired</span>' : ""}${isLow(it) ? '<span class="pill p-bad">Low</span>' : ""}</div>
      <h1>${esc(it.name)}</h1>
      <p style="margin:6px 0 0;color:var(--ink2)">${P ? esc([it.make, it.model].filter(Boolean).join(" ") || "Add make and model below") : `<b>${esc(qtyText(it))}</b> on hand${it.reorder_at != null ? ` · reorder at ${+num(it.reorder_at)}` : ""}${used ? ` · ${+used.toFixed(2)} used so far` : ""}`}${it.location_id ? " · " + esc(locPath(it.location_id)) : ""}</p></div>
    <div class="row">
      <button class="btn" id="print">Print tag</button>
      ${P ? `<button class="btn" data-mv="move">Move</button>` : `<button class="btn" data-mv="count">Count</button><button class="btn" data-mv="in">Add stock</button><button class="btn primary" data-mv="out">Use up</button>`}
      ${!P && it.reorder_url ? `<a class="btn" href="${esc(it.reorder_url)}" target="_blank" rel="noopener">Reorder</a>` : ""}
    </div>
  </header>
  <div class="pgrid">
    <form class="mainc card stack" id="ef">
      <h2>Details</h2>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:14px 18px">
        ${F("Name", "name", it.name, "text", "required")}
        <label class="f">Location<select class="i" name="loc">${locOptions(it.location_id || "")}</select></label>
        <label class="f">Store barcode (UPC)<span class="row" style="gap:6px;flex-wrap:nowrap"><input class="i" name="barcode" value="${esc(it.barcode || "")}"><button type="button" class="btn sm" data-scanto="barcode" aria-label="Scan barcode">Scan</button></span></label>
        ${P ? `${F("Make", "make", it.make)}
          <label class="f">Model number<span class="row" style="gap:6px;flex-wrap:nowrap"><input class="i" name="model" value="${esc(it.model || "")}" style="font-family:ui-monospace,Menlo,monospace"><button type="button" class="btn sm" data-scanto="model" aria-label="Scan model number">Scan</button></span></label>
          <label class="f">Serial number<span class="row" style="gap:6px;flex-wrap:nowrap"><input class="i" name="serial" value="${esc(it.serial || "")}" style="font-family:ui-monospace,Menlo,monospace"><button type="button" class="btn sm" data-scanto="serial" aria-label="Scan serial number">Scan</button></span></label>
          ${F("Owner", "owner", it.owner)}
          <label class="f">Condition<select class="i" name="condition">${["In use", "Spare", "Lent out", "Broken", "Sold", "Gone"].map(c => `<option ${it.condition === c ? "selected" : ""}>${c}</option>`).join("")}</select></label>
          ${F("Bought", "bought_on", it.bought_on, "date")}${F("Price", "price", it.price, "number", 'step="0.01"')}
          ${F("Warranty ends", "warranty_until", it.warranty_until, "date")}${F("Value now", "value", it.value, "number", 'step="0.01"')}
          <label class="f">Inside another item<select class="i" name="parent"><option value="">No</option>${S.inv.filter(i => i.kind === "property" && i.id !== it.id && !i.retired).map(i => `<option value="${i.id}" ${it.parent_id === i.id ? "selected" : ""}>${esc(i.name)} (${esc(i.code)})</option>`).join("")}</select></label>`
        : `<label class="f">Stock unit${unitSelect("unit", it.unit || "each")}</label>${F("Reorder when at or below", "reorder_at", it.reorder_at, "number", 'step="any"')}${F(`Cost per ${unitName(it.unit, 1)}`, "unit_cost", it.unit_cost, "number", 'step="0.0001"')}
          <div class="f" style="grid-column:1/-1"><span>Package sizes</span><span class="small muted" style="font-weight:400">So you can add or use it by the pack, box or roll.</span>
            <div id="packs" class="stack" style="gap:6px;margin-top:4px">${packsOf(it).map(pk => packRow(pk, it.unit)).join("")}</div>
            <button type="button" class="btn sm" id="addPack" style="align-self:flex-start;margin-top:6px">+ Package size</button></div>
          ${F("Reorder link", "reorder_url", it.reorder_url, "url")}
          <label class="f">Usually used for<select class="i" name="project">${projOptions(it.project_id || "")}</select></label>`}
      </div>
      <label class="f">Notes<textarea class="i" name="notes" rows="3">${esc(it.notes || "")}</textarea></label>
      <div class="spread"><button type="button" class="btn danger" id="retire">${it.retired ? "Bring back" : P ? "Retire (sold, gone)" : "Retire"}</button><div class="row"><button type="button" class="btn ghost danger" id="del">Delete</button><button class="btn primary">Save</button></div></div>
    </form>
    <aside class="aside">
      <div class="card"><div class="spread"><h2 style="font-size:16px">Photos</h2><label class="btn sm" style="cursor:pointer">Add photo<input type="file" accept="image/*" capture="environment" id="ph" multiple hidden></label></div>
        <p class="small muted" style="margin:4px 0 8px">${P ? "Shoot the label with the serial and model first." : "A photo helps you find it on the shelf."}</p>
        <div id="pgrid" style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">${(it.photos || []).map((p, k) => `<a href="#" data-ph="${k}" style="aspect-ratio:1;border-radius:8px;background:var(--well);display:block;overflow:hidden" aria-label="Photo ${k + 1}"><img alt="" style="width:100%;height:100%;object-fit:cover" data-path="${esc(p)}"></a>`).join("") || `<div class="small muted" style="grid-column:1/-1">No photos yet.</div>`}</div>
      </div>
      <div class="card"><h2 style="font-size:16px;margin-bottom:6px">Linked</h2>
        ${o ? `<div class="mrow"><a href="#/buy?f=all">${esc(o.store)} order ${esc(o.order_number)}</a><span class="muted small">${fmtDay((o.ordered_at || o.created_at || "").slice(0, 10))}</span></div>` : ""}
        ${project(it.project_id) ? `<div class="mrow"><a href="#/p/${it.project_id}">${esc(project(it.project_id).name)}</a><span class="muted small">project</span></div>` : ""}
        ${parent ? `<div class="mrow"><a href="#/i/${esc(parent.code)}">${esc(parent.name)}</a><span class="muted small">inside</span></div>` : ""}
        ${kids.map(k => `<div class="mrow"><a href="#/i/${esc(k.code)}">${esc(k.name)}</a><span class="muted small">part of this</span></div>`).join("")}
        ${!o && !project(it.project_id) && !parent && !kids.length ? `<div class="small muted">Nothing linked.</div>` : ""}
      </div>
      <div class="card"><h2 style="font-size:16px;margin-bottom:6px">History</h2>${hist.map(moveRow).join("") || `<div class="small muted">No moves yet.</div>`}</div>
    </aside>
  </div>`, "#/inv", main => {
    wireScanTo(main);
    const ap = $("#addPack", main); if (ap) ap.onclick = () => { $("#packs", main).insertAdjacentHTML("beforeend", packRow({ unit: "pack", per: "" }, $("#ef", main).elements.unit.value)); wirePacks(); };
    const wirePacks = () => $$("[data-pack] [data-rm]", main).forEach(b => b.onclick = () => b.closest("[data-pack]").remove());
    wirePacks();
    const us = $("#ef", main).elements.unit; if (us && !P) us.onchange = () => $$("[data-pbase]", main).forEach(x => x.textContent = unitName(us.value, 2));
    $("#print", main).onclick = () => printLabels([itemSpec(it)]);
    $$("[data-mv]", main).forEach(b => b.onclick = () => stockDialog(it, b.dataset.mv));
    $("#ef", main).onsubmit = async e => {
      e.preventDefault(); const f = e.target.elements; const v = k => f[k]?.value?.trim() || null; const n = k => f[k] == null || f[k].value === "" ? null : Number(f[k].value);
      const row = { id: it.id, name: v("name"), barcode: v("barcode"), notes: v("notes") };
      if (P) Object.assign(row, { make: v("make"), model: v("model"), serial: v("serial"), owner: v("owner"), condition: v("condition"), bought_on: v("bought_on"), price: n("price"), warranty_until: v("warranty_until"), value: n("value"), parent_id: v("parent"), retired: ["Sold", "Gone"].includes(v("condition")) ? true : it.retired });
      else {
        const unit = v("unit") || "each";
        const packs = $$("[data-pack]", main).map(r => ({ unit: $("select", r).value, per: Number($("input", r).value) })).filter(x => x.unit && x.per > 0);
        Object.assign(row, { unit, pack_sizes: packs, reorder_at: n("reorder_at"), unit_cost: n("unit_cost"), reorder_url: v("reorder_url"), project_id: v("project") });
        if (unit !== (it.unit || "each")) {
          // Same kind of unit (ft -> in): convert the numbers. Otherwise it's a relabel, so ask first.
          const k = toBase(1, it.unit || "each", unit);
          if (k != null) { row.qty = +(num(it.qty) * k).toFixed(4); if (row.reorder_at != null && n("reorder_at") === num(it.reorder_at)) row.reorder_at = +(row.reorder_at * k).toFixed(4); if (row.unit_cost != null && n("unit_cost") === num(it.unit_cost)) row.unit_cost = +(row.unit_cost / k).toFixed(4); }
          else if (!confirm(`Change the stock unit from ${unitName(it.unit, 2)} to ${unitName(unit, 2)}? The ${+num(it.qty)} on hand stays as ${+num(it.qty)} ${unitName(unit, it.qty)}. Do a count after if that's wrong.`)) return;
        }
      }
      const newLoc = v("loc");
      await save("wb_inv_items", row);
      if (newLoc !== (it.location_id || null)) await move(it, "move", null, { location: newLoc });
      await reloadInv(); toast("Saved"); renderItem(it.code);
    };
    $("#retire", main).onclick = async () => { await save("wb_inv_items", { id: it.id, retired: !it.retired }); await reloadInv(); renderItem(it.code); };
    $("#del", main).onclick = async () => { if (!confirm(`Delete ${it.name} and its history? This can't be undone. Retire keeps the record instead.`)) return; if ((it.photos || []).length) await sb.storage.from("wb-photos").remove(it.photos); await remove("wb_inv_items", it.id); await reloadInv(); go("#/inv?t=" + (P ? "property" : "supplies")); };
    const paths = (it.photos || []);
    if (paths.length) sb.storage.from("wb-photos").createSignedUrls(paths, 3600).then(({ data }) => { (data || []).forEach((r, k) => { const img = main.querySelector(`img[data-path="${CSS.escape(paths[k])}"]`); if (img && r.signedUrl) img.src = r.signedUrl; }); });
    $$("[data-ph]", main).forEach(a => a.onclick = e => { e.preventDefault(); const img = $("img", a); if (!img.src) return;
      openDialog(`<div class="dh"><h2>Photo</h2><button class="x" data-close aria-label="Close">×</button></div><div class="db"><img alt="" src="${img.src}" style="width:100%;border-radius:10px"></div><div class="df"><button class="btn danger" id="phdel">Delete photo</button><button class="btn" data-close>Close</button></div>`, d => {
        $("#phdel", d).onclick = async () => { const k = Number(a.dataset.ph); const p = it.photos[k]; await sb.storage.from("wb-photos").remove([p]); await save("wb_inv_items", { id: it.id, photos: it.photos.filter((_, j) => j !== k) }); await reloadInv(); d.close(); renderItem(it.code); };
      }); });
    $("#ph", main).onchange = async e => {
      const files = [...e.target.files]; if (!files.length) return;
      toast("Uploading " + files.length + " photo" + (files.length === 1 ? "" : "s") + "…");
      const add = [];
      for (const file of files) {
        try {
          const blob = await shrink(file);
          const path = `${it.id}/${crypto.randomUUID()}.jpg`;
          const { error } = await sb.storage.from("wb-photos").upload(path, blob, { contentType: "image/jpeg" });
          if (error) throw error; add.push(path);
        } catch (err) { toast("A photo didn't upload: " + err.message); }
      }
      if (add.length) { await save("wb_inv_items", { id: it.id, photos: [...(it.photos || []), ...add] }); await reloadInv(); renderItem(it.code); }
    };
  });
}

function packRow(pk, base) {
  return `<div class="row" data-pack style="flex-wrap:nowrap;align-items:center"><span class="small">1</span><select class="i" style="width:auto" aria-label="Package">${PACK_OPTS(pk.unit)}</select><span class="small">=</span><input class="i" type="number" step="any" min="0" value="${esc(pk.per)}" style="width:110px" aria-label="How many in one"><span class="small" data-pbase>${esc(unitName(base, 2))}</span><button type="button" class="btn ghost sm danger" data-rm aria-label="Remove package size">Remove</button></div>`;
}

async function shrink(file, max = 1600) {
  try {
    const img = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(r, "image/jpeg", 0.85));
  } catch (e) { return file; }
}
