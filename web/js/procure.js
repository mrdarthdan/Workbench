import { unitSelect, unitName } from "./units.js";
import { S, $, $$, esc, mount, money, money2, project, colorOf, save, remove, toast, route, go, openDialog, closeDialog, parseDay, today, addDays, fmtDay, fmtWhen, sb, callFn, loadAll, costCenter, chargeOptions, chargeValue, parseCharge } from "./app.js";

export const STATUS = { ordered: "Ordered", shipped: "Shipped", out_for_delivery: "Out for delivery", delivered: "Delivered", checked_in: "Checked in", return_started: "Return started", returned: "Returned", cancelled: "Cancelled" };
const STEP = { ordered: 0, shipped: 1, out_for_delivery: 2, delivered: 3, checked_in: 4 };
const itemsOf = o => S.items.filter(i => i.order_id === o.id);
const orderTotal = o => o.total ?? itemsOf(o).reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.qty) || 1), 0);
const people = () => (S.settings?.people || []).map(p => p.name);
// Projects, plus each program's shared cost centers ("cc:<id>").
const projOptions = chargeOptions;
const charged = i => i.project_id || i.cost_center_id;
function whenText(o) {
  if (o.status === "delivered") return "Delivered " + fmtDay(o.delivered_at?.slice(0, 10)) + " · check it in";
  if (o.status === "checked_in") return "Checked in";
  if (o.status === "returned") return o.refund_total ? "Refunded " + money2(o.refund_total) : "Returned";
  if (o.status === "return_started") return o.return_by ? "Return by " + fmtDay(o.return_by) : "Return in progress";
  return o.eta_text || (o.ordered_at ? "Ordered " + fmtDay(o.ordered_at.slice(0, 10)) : "");
}

export function renderProcure(params) {
  const filter = params.get("f") || "open", who = params.get("who") || "";
  const set = S.settings || {};
  const needs = S.items.filter(i => !charged(i) && !i.household);
  const t0 = today(), wk = addDays(t0, 7);
  const open = S.orders.filter(o => ["ordered", "shipped", "out_for_delivery", "delivered", "return_started"].includes(o.status));
  const returns = S.orders.filter(o => o.return_by && ["delivered", "checked_in", "return_started"].includes(o.status) && parseDay(o.return_by) >= t0).sort((a, b) => a.return_by.localeCompare(b.return_by));
  const closing = returns.filter(o => parseDay(o.return_by) <= wk);
  const monthStart = new Date(t0.getFullYear(), t0.getMonth(), 1);
  const monthOrders = S.orders.filter(o => new Date(o.ordered_at || o.created_at) >= monthStart);
  const spent = monthOrders.reduce((s, o) => s + (Number(orderTotal(o)) || 0), 0);
  const monthItems = S.items.filter(i => monthOrders.some(o => o.id === i.order_id));
  const onProjects = monthItems.filter(charged).reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.qty) || 1), 0);
  const F = { open: ["All open", o => open.includes(o)], arriving: ["Arriving", o => ["ordered", "shipped", "out_for_delivery"].includes(o.status)], delivered: ["Delivered, not checked in", o => o.status === "delivered"], returns: ["Returns", o => ["return_started", "returned"].includes(o.status)], all: ["All", () => true] };
  let list = S.orders.filter(F[filter]?.[1] || F.open[1]);
  if (who) list = list.filter(o => o.ordered_by === who);
  const byProj = {}; monthItems.filter(charged).forEach(i => { const k = chargeValue(i); byProj[k] = (byProj[k] || 0) + (Number(i.price) || 0) * (Number(i.qty) || 1); });
  const maxP = Math.max(1, ...Object.values(byProj));
  const syncLine = set.last_error ? `<span style="color:var(--bad)">Last check failed: ${esc(set.last_error)}</span>` : set.last_sync ? `Checked ${fmtWhen(set.last_sync)} · every 15 min` : set.zoho_connected ? "Waiting for the first check" : `<a href="#/sources">Connect Zoho to start pulling orders in</a>`;

  mount(`
  <header class="spread" style="align-items:flex-end">
    <div><h1>Procurement</h1><p style="margin:6px 0 0;color:var(--ink2)">Every order from your store emails, tied to a project.</p></div>
    <div class="row"><span class="small muted row" style="gap:6px"><span class="dot" style="width:8px;height:8px;border-radius:4px;background:${set.last_error ? "var(--bad)" : set.last_sync ? "var(--biz)" : "#B5AFA3"}"></span>${syncLine}</span>
      ${set.zoho_connected ? `<button class="btn" id="syncNow">Sync now</button>` : ""}
      <a class="btn" href="#/sources">Sources & rules</a><button class="btn primary" id="addReceipt">+ Add receipt</button></div>
  </header>
  <section class="stats">
    <div class="card stat"><div class="l">Open orders</div><div class="v">${open.length}</div><div class="s">${new Set(open.map(o => o.store)).size} store${new Set(open.map(o => o.store)).size === 1 ? "" : "s"}</div></div>
    <div class="card stat"><div class="l">On the way</div><div class="v">${open.filter(o => ["ordered", "shipped", "out_for_delivery"].includes(o.status)).length}</div><div class="s">${open.filter(o => o.status === "out_for_delivery").length} out for delivery</div></div>
    <div class="card stat"><div class="l">Need a project</div><div class="v" style="color:${needs.length ? "#A14A10" : "inherit"}">${needs.length}</div><div class="s">items</div></div>
    <div class="card stat"><div class="l">Returns closing</div><div class="v" style="color:${closing.length ? "var(--bad)" : "inherit"}">${closing.length}</div><div class="s">within 7 days</div></div>
    <div class="card stat"><div class="l">Spent this month</div><div class="v">${money(spent)}</div><div class="s">${money(onProjects)} on projects</div></div>
  </section>
  ${needs.length ? `<section class="needs" aria-label="Needs a project">
    <div class="spread"><h2>Needs a project · ${needs.length}</h2><span class="small muted">Suggestions come from your keyword rules</span></div>
    ${needs.slice(0, 12).map(i => { const o = S.orders.find(x => x.id === i.order_id) || {}; const sug = project(i.suggested_project_id);
      return `<div class="nrow"><div class="grow" style="min-width:240px"><div style="font-weight:500">${esc(i.name)}${i.is_category ? '<span class="cat" title="Amazon only sent a category. Rename it if you like.">category</span>' : ""}</div>
        <div class="small muted">${esc(o.store || "")} · ${esc(o.ordered_by || "")} · ${i.price != null ? money2(i.price * (i.qty || 1)) : "no price"} · ${STATUS[o.status] || ""}</div></div>
        ${sug ? `<button class="btn primary sm" data-assign="${i.id}" data-proj="${sug.id}">Assign to ${esc(sug.name)}</button>` : ""}
        <select class="i" style="width:auto;height:36px;font-size:13px" data-pick="${i.id}" aria-label="Pick a project for ${esc(i.name)}">${projOptions("", sug ? "Other project…" : "Pick a project…")}</select>
        <button class="btn sm" data-house="${i.id}">Household</button>
        ${i.is_category ? `<button class="btn ghost sm" data-rename="${i.id}">Rename</button>` : ""}
        <button class="btn ghost sm danger" data-delitem="${i.id}" aria-label="Delete ${esc(i.name)}">Delete</button></div>`; }).join("")}
    ${needs.length > 12 ? `<div class="small muted" style="padding-top:8px">${needs.length - 12} more below in the orders list.</div>` : ""}
  </section>` : ""}
  <div class="pgrid">
    <section class="mainc card" style="padding:8px 20px 14px">
      <div class="spread" style="padding:10px 0">
        <div class="seg">${Object.entries(F).map(([k, [n]]) => `<button class="${filter === k ? "on" : ""}" data-f="${k}">${n}</button>`).join("")}</div>
        <div class="seg">${["", ...people()].map(n => `<button class="${who === n ? "on" : ""}" data-who="${esc(n)}">${n ? esc(n) : "Everyone"}</button>`).join("")}</div>
      </div>
      ${list.length ? `<div class="scroll-x"><div style="min-width:640px">${list.map(o => { const its = itemsOf(o); const pj = [...new Set(its.map(i => i.project_id).filter(Boolean))].map(project).filter(Boolean); const cj = [...new Set(its.map(i => i.cost_center_id).filter(Boolean))].map(costCenter).filter(Boolean);
        const bad = ["return_started", "returned", "cancelled"].includes(o.status); const step = bad ? 4 : STEP[o.status] ?? 0;
        return `<div class="orow" data-order="${o.id}" role="button" tabindex="0">
          <div style="min-width:0"><div style="font-weight:500">${esc(its.map(i => i.name).join(", ") || "Order " + o.order_number)}${its.some(i => i.is_category) ? '<span class="cat">category</span>' : ""}</div><div class="small muted">${esc(o.store)} · #${esc(o.order_number.slice(-7))}${o.ordered_by ? " · " + esc(o.ordered_by) : ""}</div></div>
          <div class="small hide-m">${pj.length || cj.length ? pj.map(p => `<span class="row" style="gap:6px"><span class="dot" style="width:8px;height:8px;background:${colorOf(p)}"></span>${esc(p.name)}</span>`).join("") + cj.map(c => `<span class="row" style="gap:6px"><span class="dot" style="width:8px;height:8px;background:var(--ink2)"></span>${esc(c.name)}</span>`).join("") : its.length && its.every(i => i.household) ? '<span class="muted">Household</span>' : '<span style="color:#A14A10">Unassigned</span>'}</div>
          <div class="hide-m"><div class="small" style="font-weight:600;color:${bad ? "var(--bad)" : o.status === "delivered" ? "var(--good)" : "inherit"}">${STATUS[o.status]}</div><div class="small muted">${esc(whenText(o))}</div></div>
          <div class="steps hide-m" aria-label="${STATUS[o.status]}">${[0, 1, 2, 3, 4].map(k => `<i class="${k <= step ? (bad ? "bad" : "on") : ""}"></i>`).join("")}</div>
          <div style="text-align:right">${money2(orderTotal(o))}</div></div>`; }).join("")}</div></div>
      <div class="small muted" style="padding-top:10px;border-top:1px solid var(--line2)">Ordered → Shipped → Out for delivery → Delivered → Checked in. Status moves as the store's emails arrive.</div>`
      : `<div class="empty" style="margin:10px 0">${S.orders.length ? "No orders match this filter." : "No orders yet. Once Zoho is connected, orders from the Workbench folder show up here within 15 minutes. You can also add a receipt by hand."}</div>`}
    </section>
    <aside class="aside">
      <div class="card"><h3 style="font-family:var(--head);font-size:16px;margin-bottom:8px">Return windows</h3>
        ${returns.slice(0, 8).map(o => `<div class="mrow"><span>${esc(itemsOf(o).map(i => i.name).join(", ") || o.order_number)}</span><span style="font-weight:600;white-space:nowrap;color:${parseDay(o.return_by) <= wk ? "var(--bad)" : "var(--ink2)"}">${fmtDay(o.return_by)}</span></div>`).join("") || `<div class="small muted">Nothing delivered with a return window open.</div>`}
        <div class="tiny muted" style="margin-top:8px">Estimated as ${set.return_days || 30} days after delivery. Change it in Settings.</div></div>
      <div class="card"><h3 style="font-family:var(--head);font-size:16px;margin-bottom:8px">${t0.toLocaleDateString(undefined, { month: "long" })} by project</h3>
        ${Object.entries(byProj).sort((a, b) => b[1] - a[1]).map(([pid, amt]) => { const cc = pid.startsWith("cc:") ? costCenter(pid.slice(3)) : null; const p = cc ? null : project(pid); const name = cc ? cc.name + " (shared)" : p?.name;
          return name ? `<div style="padding:7px 0"><div class="spread small"><span>${esc(name)}</span><span>${money(amt)}</span></div><div class="bar" style="margin-top:6px"><i style="width:${amt / maxP * 100}%;background:${cc ? "var(--ink2)" : colorOf(p)}"></i></div></div>` : ""; }).join("") || `<div class="small muted">Assign items to projects to see this.</div>`}
      </div>
    </aside>
  </div>`, "#/buy", main => {
    $$("[data-f]", main).forEach(b => b.onclick = () => go(`#/buy?f=${b.dataset.f}${who ? "&who=" + encodeURIComponent(who) : ""}`));
    $$("[data-who]", main).forEach(b => b.onclick = () => go(`#/buy?f=${filter}${b.dataset.who ? "&who=" + encodeURIComponent(b.dataset.who) : ""}`));
    $$("[data-order]", main).forEach(r => { r.onclick = () => orderDialog(S.orders.find(o => o.id === r.dataset.order)); r.onkeydown = e => { if (e.key === "Enter") r.click(); }; });
    $$("[data-assign]", main).forEach(b => b.onclick = () => assign(b.dataset.assign, b.dataset.proj, false));
    $$("[data-pick]", main).forEach(s => s.onchange = () => s.value && assign(s.dataset.pick, s.value, true));
    $$("[data-house]", main).forEach(b => b.onclick = async () => { const i = S.items.find(x => x.id === b.dataset.house); Object.assign(i, await save("wb_order_items", { id: i.id, household: true })); toast("Marked household"); route(); });
    $$("[data-rename]", main).forEach(b => b.onclick = () => renameItem(S.items.find(x => x.id === b.dataset.rename)));
    $$("[data-delitem]", main).forEach(b => b.onclick = () => deleteLine(S.items.find(x => x.id === b.dataset.delitem)));
    $("#addReceipt").onclick = () => receiptDialog();
    const sn = $("#syncNow", main); if (sn) sn.onclick = async () => { sn.disabled = true; sn.textContent = "Checking…"; const r = await callFn("/sync"); await loadAll(); toast(r.ok ? r.result : "Sync failed: " + r.error); route(); };
  });
}

async function assign(itemId, target, manual) {
  const i = S.items.find(x => x.id === itemId);
  const ch = parseCharge(target);
  Object.assign(i, await save("wb_order_items", { id: i.id, ...ch, household: false }));
  if (ch.cost_center_id) { toast(`Charged to ${costCenter(ch.cost_center_id)?.name || "the cost center"}`); return route(); }
  const projectId = ch.project_id;
  const p = project(projectId);
  // Link to a matching needed part on that project, if there is one.
  const part = S.parts.find(x => x.project_id === projectId && x.status !== "received" && !x.order_item_id && wordsOf(x.name).some(w => wordsOf(i.name).includes(w)));
  if (part) Object.assign(part, await save("wb_parts", { id: part.id, order_item_id: i.id, status: "ordered" }));
  toast(`Assigned to ${p.name}${part ? " · matched part " + part.name : ""}`);
  if (manual && !i.is_category) return ruleOffer(i, p);
  if (manual && i.is_category) return ruleOffer(i, p);
  route();
}
const STOP = new Set(["the", "and", "for", "with", "pack", "set", "of", "a", "an", "in", "to", "pcs", "pc", "inch", "in.", "x", "new", "item", "items"]);
const wordsOf = s => String(s).toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(w => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));

function ruleOffer(i, p) {
  route();
  const words = wordsOf(i.name).slice(0, 3);
  if (!words.length) return;
  openDialog(`<form id="rf"><div class="dh"><h2>Remember this?</h2><button type="button" class="x" data-close aria-label="Close">×</button></div>
    <div class="db"><p style="margin:0">Suggest <b>${esc(p.name)}</b> next time an item contains any of these words:</p>
    <label class="f">Words <span class="muted" style="font-weight:400">(comma separated)</span><input class="i" name="w" value="${esc(words.join(", "))}"></label>
    ${people().length > 1 ? `<label class="row small" style="font-weight:400"><input type="checkbox" name="only"> Only for ${esc(S.orders.find(o => o.id === i.order_id)?.ordered_by || people()[0])}'s orders</label>` : ""}</div>
    <div class="df"><button type="button" class="btn" data-close>No thanks</button><button class="btn primary">Save rule</button></div></form>`, d => {
    $("#rf", d).onsubmit = async e => { e.preventDefault(); const f = e.target;
      const ws = f.w.value.split(",").map(x => x.trim().toLowerCase()).filter(Boolean); if (!ws.length) return closeDialog();
      const r = await save("wb_rules", { words: ws, project_id: p.id, only_who: f.only?.checked ? (S.orders.find(o => o.id === i.order_id)?.ordered_by || null) : null });
      S.rules.push(r); await applyRule(r); closeDialog(); toast("Rule saved"); route(); };
  });
}
export async function applyRule(r) {
  for (const it of S.items.filter(x => !x.project_id && !x.cost_center_id && !x.household && !x.suggested_project_id)) {
    const o = S.orders.find(q => q.id === it.order_id);
    if (r.only_who && o?.ordered_by !== r.only_who) continue;
    const n = " " + it.name.toLowerCase().replace(/[^a-z0-9.]+/g, " ") + " ";
    if (r.words.some(w => n.includes(" " + w.toLowerCase().replace(/[^a-z0-9.]+/g, " ").trim()))) Object.assign(it, await save("wb_order_items", { id: it.id, suggested_project_id: r.project_id }));
  }
}

// Removes one order line made by mistake. The order itself stays.
async function deleteLine(i, after) {
  if (!i) return;
  if (!confirm(`Delete "${i.name}" from this order? Use this for lines made by mistake. The email stays in Zoho.`)) return;
  await remove("wb_order_items", i.id);
  S.items = S.items.filter(x => x.id !== i.id);
  toast("Line deleted");
  if (after) after(); else route();
}

// Inventory status of one order line, with a button to stock it.
function invBit(i) {
  if (i.inv_status === "stocked") {
    const made = (S.inv || []).filter(x => x.order_item_id === i.id);
    return made.length ? `<span class="small" style="color:var(--good)">In inventory:</span> ${made.slice(0, 3).map(x => `<a class="small" href="#/i/${esc(x.code)}" data-close>${esc(x.code)}</a>`).join(" ")}${made.length > 3 ? ` <span class="small muted">+${made.length - 3}</span>` : ""}`
      : `<span class="small" style="color:var(--good)">Added to an existing supply</span>`;
  }
  return `<button type="button" class="btn sm" data-stock="${i.id}">Add to inventory</button>${i.inv_status === "skipped" ? '<span class="small muted">skipped before</span>' : ""}`;
}

function renameItem(i) {
  openDialog(`<form id="rn"><div class="dh"><h2>Rename item</h2><button type="button" class="x" data-close aria-label="Close">×</button></div>
    <div class="db"><p class="small muted" style="margin:0">Amazon's newer emails only include a category like "${esc(i.name)}". Type what it really is.</p><label class="f">Name<input class="i" name="n" value="${esc(i.name)}" required></label></div>
    <div class="df"><span></span><button class="btn primary">Save</button></div></form>`, d => {
    $("#rn", d).onsubmit = async e => { e.preventDefault(); Object.assign(i, await save("wb_order_items", { id: i.id, name: e.target.n.value.trim(), is_category: false })); closeDialog(); route(); };
  });
}

export function orderDialog(o) {
  const its = itemsOf(o);
  const evs = S.events.filter(e => e.order_id === o.id).sort((a, b) => b.at.localeCompare(a.at));
  const amazon = o.store === "Amazon" ? `https://www.amazon.com/gp/your-account/order-details?orderID=${encodeURIComponent(o.order_number)}` : null;
  openDialog(`<form id="of">
    <div class="dh"><div><h2>${esc(o.store)} order</h2><div class="small muted">#${esc(o.order_number)}${o.ordered_by ? " · " + esc(o.ordered_by) : ""}${o.ordered_at ? " · " + fmtDay(o.ordered_at.slice(0, 10)) : ""}</div></div><button type="button" class="x" data-close aria-label="Close">×</button></div>
    <div class="db">
      <div class="row" style="align-items:flex-end">
        <label class="f grow">Status<select class="i" name="status">${Object.entries(STATUS).map(([k, n]) => `<option value="${k}" ${o.status === k ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        <label class="f" style="width:140px">Total<input class="i" name="total" type="number" step="0.01" value="${o.total ?? ""}"></label>
        <label class="f" style="width:170px">Return by<input class="i" name="ret" type="date" value="${o.return_by || ""}"></label>
      </div>
      ${o.status === "delivered" ? `<button type="button" class="btn primary" id="checkin" style="align-self:flex-start">Check it in: it arrived and it's right</button>` : ""}
      <div class="stack" style="gap:8px"><div class="spread"><h3>Items</h3>${amazon ? `<a class="small" href="${amazon}" target="_blank" rel="noopener">Open on Amazon</a>` : ""}</div>
      ${its.map(i => `<div class="card tight stack" style="gap:8px" data-item="${i.id}">
        <div class="row"><input class="i grow" name="n_${i.id}" value="${esc(i.name)}" aria-label="Item name">${i.is_category ? '<span class="cat">category</span>' : ""}</div>
        <div class="row"><input class="i" style="width:80px" name="q_${i.id}" type="number" step="any" value="${i.qty}" aria-label="Qty">
        <span style="width:150px">${unitSelect("u_" + i.id, i.unit || "each", 'aria-label="Unit"')}</span>
        <input class="i" style="width:110px" name="p_${i.id}" type="number" step="0.01" value="${i.price ?? ""}" placeholder="$ each" aria-label="Price per unit">
        <select class="i grow" name="j_${i.id}" aria-label="Project or cost center">${projOptions(chargeValue(i))}</select>
        <label class="row small" style="font-weight:400;gap:6px"><input type="checkbox" name="h_${i.id}" ${i.household ? "checked" : ""}> Household</label></div>
        <div class="spread"><div class="row" style="gap:8px">${invBit(i)}</div><button type="button" class="btn ghost sm danger" data-rmline="${i.id}">Delete line</button></div></div>`).join("")}
      <button type="button" class="btn sm" id="addItem" style="align-self:flex-start">+ Add item</button></div>
      <label class="f">Notes<textarea class="i" name="notes" rows="2">${esc(o.notes || "")}</textarea></label>
      ${evs.length ? `<div class="stack" style="gap:4px"><h3>History</h3>${evs.map(e => `<div class="mrow"><span>${esc(STATUS[e.kind] || ({ refund: "Refund", update: "Update" }[e.kind]) || e.kind)}${e.detail ? ` <span class="muted">· ${esc(e.detail)}</span>` : ""}</span><span class="muted small">${fmtWhen(e.at)}</span></div>`).join("")}</div>` : ""}
    </div>
    <div class="df"><button type="button" class="btn danger" id="delO">Delete order</button><div class="row"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></div></div>
  </form>`, d => {
    const f = $("#of", d);
    $("#addItem", d).onclick = async () => { const it = await save("wb_order_items", { order_id: o.id, name: "New item", qty: 1 }); S.items.push(it); orderDialog(o); };
    const ci = $("#checkin", d); if (ci) ci.onclick = async () => { Object.assign(o, await save("wb_orders", { id: o.id, status: "checked_in" })); S.events.push(await save("wb_order_events", { order_id: o.id, kind: "checked_in", detail: "by " + S.me }));
      for (const i of its) { const part = S.parts.find(x => x.order_item_id === i.id); if (part) Object.assign(part, await save("wb_parts", { id: part.id, status: "received" })); }
      closeDialog(); toast("Checked in"); route(); };
    const persist = async () => {
      const up = { id: o.id, status: f.status.value, total: f.total.value === "" ? null : Number(f.total.value), return_by: f.ret.value || null, notes: f.notes.value.trim() || null };
      if (up.status !== o.status) S.events.push(await save("wb_order_events", { order_id: o.id, kind: up.status, detail: "set by " + S.me }));
      Object.assign(o, await save("wb_orders", up));
      for (const i of its) {
        if (!f["n_" + i.id]) continue;
        const name = f["n_" + i.id].value.trim() || i.name;
        Object.assign(i, await save("wb_order_items", { id: i.id, name, is_category: i.is_category && name === i.name, qty: Number(f["q_" + i.id].value || 1), unit: f["u_" + i.id].value || "each", price: f["p_" + i.id].value === "" ? null : Number(f["p_" + i.id].value), ...parseCharge(f["j_" + i.id].value), household: f["h_" + i.id].checked }));
      }
    };
    f.onsubmit = async e => { e.preventDefault(); await persist(); closeDialog(); toast("Saved"); route(); };
    // Save what's typed first, so a renamed line goes into inventory with its new name.
    $$("[data-stock]", d).forEach(b => b.onclick = async () => {
      b.disabled = true;
      try { await persist(); const { putAwayDialog } = await import("./inventory.js"); route(); putAwayDialog(S.items.find(x => x.id === b.dataset.stock)); }
      catch (err) { b.disabled = false; }
    });
    $$("[data-rmline]", d).forEach(b => b.onclick = () => deleteLine(S.items.find(x => x.id === b.dataset.rmline), () => { route(); orderDialog(o); }));
    $("#delO", d).onclick = async () => { if (!confirm("Delete this order and its items from Benchwright? The email stays in Zoho.")) return;
      await remove("wb_orders", o.id); S.orders = S.orders.filter(x => x.id !== o.id); S.items = S.items.filter(x => x.order_id !== o.id); closeDialog(); route(); };
  });
}

export function receiptDialog(prefill = {}) {
  const rows = prefill.items?.length ? prefill.items : [{ name: "", qty: 1, price: "" }];
  openDialog(`<form id="rc"><div class="dh"><h2>Add a receipt</h2><button type="button" class="x" data-close aria-label="Close">×</button></div>
    <div class="db">
      <div class="row" style="align-items:flex-end"><label class="f grow">Store<input class="i" name="store" required value="${esc(prefill.store || "")}" placeholder="Home Depot, Lowe's, Walmart…"></label>
      <label class="f" style="width:170px">Date<input class="i" name="date" type="date" value="${prefill.date || new Date().toISOString().slice(0, 10)}"></label></div>
      <div class="row" style="align-items:flex-end"><label class="f grow">Order or receipt # <span class="muted" style="font-weight:400">(optional)</span><input class="i" name="num" value="${esc(prefill.order_number || "")}"></label>
      <label class="f" style="width:150px">Bought by<select class="i" name="who">${people().map(n => `<option ${n === S.me ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
      <label class="f" style="width:150px">Status<select class="i" name="status"><option value="checked_in">Have it</option><option value="ordered">Ordered</option><option value="shipped">Shipped</option></select></label></div>
      <div class="stack" style="gap:8px" id="lines">${rows.map(lineHtml).join("")}</div>
      <button type="button" class="btn sm" id="moreLine" style="align-self:flex-start">+ Another item</button>
      <label class="f" style="width:160px">Total (with tax)<input class="i" name="total" type="number" step="0.01" placeholder="sum of items"></label>
    </div>
    <div class="df"><span></span><div class="row"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save receipt</button></div></div></form>`, d => {
    $("#moreLine", d).onclick = () => $("#lines", d).insertAdjacentHTML("beforeend", lineHtml({ name: "", qty: 1, price: "" }));
    $("#rc", d).onsubmit = async e => { e.preventDefault(); const f = e.target;
      const lines = $$(".line", d).map(l => ({ name: $("[data-n]", l).value.trim(), qty: Number($("[data-q]", l).value || 1), unit: $("[data-u]", l).value || "each", price: $("[data-p]", l).value === "" ? null : Number($("[data-p]", l).value), ...parseCharge($("[data-j]", l).value) })).filter(x => x.name);
      if (!lines.length) { toast("Add at least one item"); return; }
      const total = f.total.value ? Number(f.total.value) : lines.reduce((s, x) => s + (x.price || 0) * x.qty, 0);
      const at = new Date(f.date.value + "T12:00:00").toISOString();
      const o = await save("wb_orders", { store: f.store.value.trim(), order_number: f.num.value.trim() || "R-" + Date.now().toString(36).toUpperCase(), ordered_by: f.who.value, ordered_at: at, status: f.status.value, total, delivered_at: f.status.value === "checked_in" ? at : null });
      S.orders.unshift(o);
      for (const x of lines) S.items.push(await save("wb_order_items", { order_id: o.id, ...x }));
      S.events.push(await save("wb_order_events", { order_id: o.id, kind: "ordered", at, detail: "added by hand" }));
      if (prefill.mailId) await sb.from("wb_mail").update({ status: "manual", order_id: o.id, body_text: null }).eq("id", prefill.mailId);
      closeDialog(); toast("Receipt saved"); await loadAll(); route(); };
  });
}
const lineHtml = x => `<div class="line row card tight"><input class="i grow" data-n placeholder="Item" value="${esc(x.name)}" aria-label="Item" style="min-width:160px"><input class="i" style="width:70px" data-q type="number" step="any" value="${x.qty}" aria-label="Qty"><span style="width:140px">${unitSelect("ru", x.unit || "each", 'data-u aria-label="Unit"')}</span><input class="i" style="width:100px" data-p type="number" step="0.01" placeholder="$ each" value="${x.price ?? ""}" aria-label="Price per unit"><select class="i" style="flex:1;min-width:150px" data-j aria-label="Project or cost center">${projOptions(chargeValue(x))}</select></div>`;
