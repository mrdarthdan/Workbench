import { S, $, $$, esc, mount, project, save, remove, toast, route, go, callFn, loadAll, fmtWhen, sb } from "./app.js";
import { receiptDialog, applyRule } from "./procure.js";

let status = null;

export function renderSources(params) {
  const z = params.get("zoho");
  if (z) { toast(z === "connected" ? "Zoho connected. Checking the folder now…" : "Zoho didn't connect. Try again."); history.replaceState(null, "", "#/sources");
    if (z === "connected") callFn("/sync").then(async r => { await loadAll(); toast(r.ok ? r.result : "First check failed: " + r.error); route(); }); }
  if (!status) callFn("/status").then(r => { status = r; route(); }).catch(() => {});
  const set = S.settings || {};
  const unreadable = S.mail.filter(m => m.status === "unreadable");
  const recent = S.mail.filter(m => m.status === "parsed" || m.status === "manual").slice(0, 8);
  const redirect = status?.redirect || "https://htkbjbfjipbrzidnafrs.supabase.co/functions/v1/workbench-mail/oauth/callback";
  const steps = [
    [true, "Folder and filter in Zoho Mail", `A folder named <b>${esc(set.zoho_folder || "Workbench")}</b>, and an incoming filter that moves mail from Amazon's order senders and homedepot.com into it.`],
    [!!status?.secrets, "Zoho API client", `At <a href="https://api-console.zoho.com" target="_blank" rel="noopener">api-console.zoho.com</a>, add a <b>Server-based Application</b>. Homepage: <code>https://darthdan.vpages.site/benchwright/</code>. Redirect URI:<br><code style="word-break:break-all">${esc(redirect)}</code> <button class="btn ghost sm" id="copyR" type="button">Copy</button>`],
    [!!status?.secrets, "Client keys in Supabase", `In Supabase → Edge Functions → Secrets, add <code>ZOHO_CLIENT_ID</code> and <code>ZOHO_CLIENT_SECRET</code> from that client.`],
    [!!set.zoho_connected, "Connect", `Press <b>Connect Zoho</b> and approve read-only access.`]
  ];

  mount(`
  <div class="crumbs"><a href="#/">Home</a> / <a href="#/buy">Procurement</a> / Sources & rules</div>
  <div><h1>Sources & rules</h1><p style="margin:6px 0 0;color:var(--ink2);max-width:760px">Every 15 minutes Benchwright checks one Zoho folder and reads each store email with a fixed template. No AI is used. Only the order details are saved; the email itself stays in Zoho.</p></div>
  <div class="pgrid">
    <div class="mainc stack" style="gap:22px">
      <section class="card">
        <div class="spread"><h2>Zoho Mail · daniel@crowder.cloud</h2>
          <span class="pill ${set.zoho_connected ? (set.last_error ? "p-bad" : "p-good") : "p-warn"}">${set.zoho_connected ? (set.last_error ? "Problem" : "Connected") : "Not connected"}</span></div>
        <div class="small" style="margin-top:8px;color:var(--ink2)">${set.last_error ? `<span style="color:var(--bad)">${esc(set.last_error)}</span>` : set.last_result ? esc(set.last_result) + " · " + fmtWhen(set.last_sync) : "No checks yet."}</div>
        <div class="row" style="margin-top:14px">
          <button class="btn primary" id="connect">${set.zoho_connected ? "Reconnect Zoho" : "Connect Zoho"}</button>
          ${set.zoho_connected ? `<button class="btn" id="syncNow">Sync now</button><button class="btn danger" id="disc">Disconnect</button>` : ""}
          <label class="row small" style="margin-left:auto">Folder <input class="i" id="folder" style="width:160px;height:36px" value="${esc(set.zoho_folder || "Workbench")}"><button class="btn sm" id="saveFolder">Save</button></label>
        </div>
        ${set.zoho_connected && !set.last_error ? "" : `<ol class="stack" style="margin:16px 0 0;padding-left:20px;gap:10px">${steps.map(([ok, t, d]) => `<li><b>${ok ? "✓ " : ""}${t}</b><div class="small" style="color:var(--ink2);line-height:1.5;margin-top:2px">${d}</div></li>`).join("")}</ol>`}
      </section>

      <section class="card">
        <div class="spread"><h2>Couldn't read · ${unreadable.length}</h2>${unreadable.length ? `<button class="btn sm" id="reparse">Try the templates again</button>` : ""}</div>
        ${unreadable.length ? unreadable.map(m => `<div class="nrow" style="border-color:var(--line2)"><div class="grow" style="min-width:240px"><div style="font-weight:500">${esc(m.subject || "(no subject)")}</div><div class="small muted">${esc(m.from_addr || "")} · ${fmtWhen(m.received_at)} · ${esc(m.error || "")}</div></div>
          <button class="btn primary sm" data-manual="${m.id}">Enter by hand</button><button class="btn sm" data-ignore="${m.id}">Ignore</button></div>`).join("")
          : `<div class="small muted" style="margin-top:6px">Everything so far was read by a template.</div>`}
        <div class="tiny muted" style="margin-top:10px">An AI reader for these can be added later. It would only run when you press a button.</div>
      </section>

      <section class="card">
        <h2 style="margin-bottom:8px">Store templates</h2>
        <div class="mods">${(status?.templates || [{ store: "Amazon", reads: "Ordered, shipped, out for delivery, delivered, returns, refunds" }, { store: "Home Depot", reads: "Order, shipped, ready for pickup, delivered" }]).map(t => `<div class="card tight"><div class="spread"><b>${esc(t.store)}</b><span class="tiny" style="color:var(--good);font-weight:600">Working</span></div><div class="small muted" style="margin-top:2px">${esc(t.reads)}</div></div>`).join("")}</div>
        <p class="small muted" style="margin:10px 0 0">Amazon's newer emails name a category ("Kitchen Gadgets"), not the product. Those items get a <span class="cat" style="margin:0">category</span> tag; refund and return emails fill in real names when they arrive.</p>
      </section>

      ${recent.length ? `<section class="card"><h2 style="margin-bottom:6px">Recently read</h2>${recent.map(m => `<div class="mrow"><span>${esc(m.subject || "")}</span><span class="small muted">${fmtWhen(m.received_at)}</span></div>`).join("")}</section>` : ""}
    </div>

    <aside class="aside">
      <div class="card">
        <h3 style="font-family:var(--head);font-size:16px">Project rules</h3>
        <div class="small muted" style="margin:2px 0 8px">If an item's name has one of these words, suggest this project.</div>
        ${S.rules.map(r => { const p = project(r.project_id); return `<div class="mrow"><span><span class="muted">${esc(r.words.join(", "))}</span>${r.only_who ? ` <span class="tiny muted">(${esc(r.only_who)} only)</span>` : ""}<br><b>→ ${esc(p?.name || "deleted project")}</b></span><button class="btn ghost sm" data-delr="${r.id}" aria-label="Delete rule">×</button></div>`; }).join("") || `<div class="small muted">No rules yet. When you assign an item by hand, Benchwright offers to make one.</div>`}
        <form class="stack" id="addRule" style="margin-top:12px;gap:8px">
          <input class="i" name="w" placeholder="Words, comma separated" aria-label="Words" required>
          <select class="i" name="p" required aria-label="Project"><option value="">Project…</option>${S.projects.filter(p => p.status !== "archived").map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select>
          <button class="btn sm" style="align-self:flex-start">Add rule</button></form>
      </div>
      <div class="card small" style="line-height:1.5;background:var(--ink);color:#EDEAE3;border-color:var(--ink)">
        <div style="font-weight:600;color:#fff;margin-bottom:4px">What gets stored</div>
        Store, order number, items, quantities, prices, dates, status and who ordered. Emails no template can read are kept here as text until you deal with them, then cleared.
      </div>
    </aside>
  </div>`, "#/sources", main => {
    $("#connect").onclick = async () => { const r = await callFn("/oauth/start"); if (r.url) location.href = r.url; else toast(r.error || "Couldn't start"); };
    const sn = $("#syncNow", main); if (sn) sn.onclick = async () => { sn.disabled = true; sn.textContent = "Checking…"; const r = await callFn("/sync"); await loadAll(); toast(r.ok ? r.result : "Sync failed: " + r.error); route(); };
    const dc = $("#disc", main); if (dc) dc.onclick = async () => { if (!confirm("Disconnect Zoho? Benchwright stops checking for new orders. Saved orders stay.")) return; await callFn("/disconnect"); await loadAll(); route(); };
    $("#saveFolder").onclick = async () => { const v = $("#folder").value.trim(); if (!v) return; await save("wb_settings", { id: 1, zoho_folder: v }); await callFn("/folder"); S.settings.zoho_folder = v; toast("Folder saved"); };
    const cr = $("#copyR", main); if (cr) cr.onclick = () => { navigator.clipboard.writeText(redirect); toast("Copied"); };
    const rp = $("#reparse", main); if (rp) rp.onclick = async () => { const r = await callFn("/reparse"); await loadAll(); toast(`${r.fixed || 0} read on the second try`); route(); };
    $$("[data-ignore]", main).forEach(b => b.onclick = async () => { await sb.from("wb_mail").update({ status: "ignored", body_text: null }).eq("id", b.dataset.ignore); S.mail = S.mail.filter(m => m.id !== b.dataset.ignore); route(); });
    $$("[data-manual]", main).forEach(b => b.onclick = () => { const m = S.mail.find(x => x.id === b.dataset.manual);
      const store = /amazon/i.test(m.from_addr || "") ? "Amazon" : /homedepot/i.test(m.from_addr || "") ? "Home Depot" : (m.from_addr || "").replace(/.*@/, "").replace(/>.*/, "").split(".").slice(-2, -1)[0] || "";
      receiptDialog({ store: store.charAt(0).toUpperCase() + store.slice(1), date: (m.received_at || "").slice(0, 10), mailId: m.id }); });
    $$("[data-delr]", main).forEach(b => b.onclick = async () => { await remove("wb_rules", b.dataset.delr); S.rules = S.rules.filter(r => r.id !== b.dataset.delr); route(); });
    $("#addRule").onsubmit = async e => { e.preventDefault(); const f = e.target;
      const r = await save("wb_rules", { words: f.w.value.split(",").map(x => x.trim().toLowerCase()).filter(Boolean), project_id: f.p.value });
      S.rules.push(r); await applyRule(r); toast("Rule added"); route(); };
  });
}
