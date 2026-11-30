// Workbench mail job: reads the "Workbench" folder in Zoho Mail (read-only), runs the store
// templates, and saves orders. No AI. Runs every 15 minutes from pg_cron, or on "Sync now".
import { createClient } from "npm:@supabase/supabase-js@2";
import { parseEmail, matchRule, TEMPLATES, TEMPLATE_VERSION } from "./parsers.js";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ZOHO_ID = Deno.env.get("ZOHO_CLIENT_ID") || "";
const ZOHO_SECRET = Deno.env.get("ZOHO_CLIENT_SECRET") || "";
const APP_URL = "https://darthdan.vpages.site/workbench/";
const REDIRECT = `${SB_URL}/functions/v1/workbench-mail/oauth/callback`;
const SCOPES = "ZohoMail.messages.READ,ZohoMail.folders.READ,ZohoMail.accounts.READ";
const MAIL_HOSTS: Record<string, string> = { us: "https://mail.zoho.com", eu: "https://mail.zoho.eu", in: "https://mail.zoho.in", au: "https://mail.zoho.com.au", jp: "https://mail.zoho.jp", ca: "https://mail.zohocloud.ca" };

const db = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "content-type": "application/json" } });

// ---------- small helpers ----------
async function getPriv(key: string) { const { data } = await db.from("wb_private").select("value").eq("key", key).maybeSingle(); return data?.value ?? null; }
async function setPriv(key: string, value: string) { await db.from("wb_private").upsert({ key, value, updated_at: new Date().toISOString() }); }
const decode = (s: string) => String(s || "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const emailsIn = (s: string) => (decode(s).toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || []);

async function member(req: Request) {
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!tok) return null;
  const { data } = await db.auth.getUser(tok);
  const u = data?.user; if (!u) return null;
  const { data: m } = await db.from("wb_members").select("name,email").or(`user_id.eq.${u.id},email.eq.${(u.email || "").toLowerCase()}`).maybeSingle();
  return m ? { ...m, user_id: u.id } : null;
}

// ---------- Zoho ----------
async function zohoToken() {
  const cached = await getPriv("zoho_access");
  if (cached) { const c = JSON.parse(cached); if (c.exp > Date.now() + 60000) return c; }
  const refresh = await getPriv("zoho_refresh");
  if (!refresh) throw new Error("Zoho isn't connected yet. Press Connect Zoho on the Sources page.");
  const accounts = (await getPriv("zoho_accounts_server")) || "https://accounts.zoho.com";
  const r = await fetch(`${accounts}/oauth/v2/token?` + new URLSearchParams({ refresh_token: refresh, client_id: ZOHO_ID, client_secret: ZOHO_SECRET, grant_type: "refresh_token" }), { method: "POST" });
  const j = await r.json();
  if (!j.access_token) throw new Error("Zoho sign-in expired or was removed. Press Connect Zoho again. (" + (j.error || r.status) + ")");
  const host = (await getPriv("zoho_mail_host")) || MAIL_HOSTS.us;
  const c = { token: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000, host };
  await setPriv("zoho_access", JSON.stringify(c));
  return c;
}

async function zget(path: string) {
  const t = await zohoToken();
  const r = await fetch(t.host + path, { headers: { Authorization: `Zoho-oauthtoken ${t.token}`, Accept: "application/json" } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || (j.status && j.status.code && j.status.code !== 200)) throw new Error(`Zoho ${path.split("?")[0]} → ${j?.status?.description || r.status}`);
  return j.data;
}

async function zohoAccountAndFolder(folderName: string) {
  let acct = await getPriv("zoho_account");
  if (!acct) { const a = await zget("/api/accounts"); acct = String(a?.[0]?.accountId || ""); if (!acct) throw new Error("No Zoho mail account found"); await setPriv("zoho_account", acct); }
  const key = "zoho_folder:" + folderName.toLowerCase();
  let fid = await getPriv(key);
  if (!fid) {
    const folders = await zget(`/api/accounts/${acct}/folders`);
    const f = (folders || []).find((x: any) => String(x.folderName || "").toLowerCase() === folderName.toLowerCase() || String(x.path || "").toLowerCase() === "/" + folderName.toLowerCase());
    if (!f) throw new Error(`Zoho folder "${folderName}" not found. Create it and a filter that moves store emails into it.`);
    fid = String(f.folderId); await setPriv(key, fid);
  }
  return { acct, fid };
}

// ---------- saving orders ----------
const RANK: Record<string, number> = { ordered: 1, shipped: 2, out_for_delivery: 3, delivered: 4, checked_in: 5 };
const KIND_STATUS: Record<string, string> = { ordered: "ordered", shipped: "shipped", out_for_delivery: "out_for_delivery", delivered: "delivered", return_started: "return_started", cancelled: "cancelled" };

function whoFor(people: any[], addrs: string[], fallback?: string) {
  for (const p of people || []) for (const e of p.emails || []) if (addrs.includes(String(e).toLowerCase())) return p.name;
  return fallback || people?.[0]?.name || null;
}

// "Arriving today" in an email from three weeks ago means that day, not today.
function fixEta(eta: string | null, at: string) {
  if (!eta || !/\b(today|tomorrow)\b/i.test(eta)) return eta;
  const d = new Date(at); const az = (x: Date) => x.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Phoenix" });
  const t = new Date(d.getTime() + 86400000);
  return eta.replace(/\btoday\b/i, az(d)).replace(/\btomorrow\b/i, az(t));
}

async function saveOrder(p: any, who: string | null, at: string, settings: any, rules: any[]) {
  p = { ...p, eta_text: fixEta(p.eta_text, at) };
  const { data: existing } = await db.from("wb_orders").select("*").eq("store", p.store).eq("order_number", p.order_number).maybeSingle();
  let order = existing;
  const next = KIND_STATUS[p.kind];
  if (!order) {
    const ins: any = { store: p.store, order_number: p.order_number, ordered_by: who, status: next || "ordered", eta_text: p.eta_text, total: p.total, tracking: p.tracking, ordered_at: p.kind === "ordered" ? at : null };
    if (p.kind === "delivered") { ins.delivered_at = at; ins.return_by = addDays(at, settings.return_days || 30); }
    // First email we ever see is a refund: the order was already returned or never arrived.
    if (p.kind === "refund") { ins.refund_total = p.refund ?? null; if (p.refund_for_items) ins.status = "returned"; ins.eta_text = null; }
    const { data, error } = await db.from("wb_orders").insert(ins).select().single();
    if (error) throw error; order = data;
  } else {
    const up: any = {};
    if (next) {
      const cur = order.status;
      if (["return_started", "cancelled"].includes(next) || (RANK[next] && (RANK[next] > (RANK[cur] || 0)) && !["returned", "cancelled", "return_started"].includes(cur))) up.status = next;
    }
    if (p.kind === "delivered" && !order.delivered_at) { up.delivered_at = at; up.return_by = addDays(at, settings.return_days || 30); up.eta_text = null; }
    else if (p.eta_text && !["delivered", "checked_in", "returned"].includes(order.status)) up.eta_text = p.eta_text;
    if (p.total != null && order.total == null) up.total = p.total;
    if (p.tracking && !order.tracking) up.tracking = p.tracking;
    if (p.kind === "ordered" && !order.ordered_at) up.ordered_at = at;
    if (!order.ordered_by && who) up.ordered_by = who;
    if (p.kind === "refund") { up.refund_total = Number(order.refund_total || 0) + Number(p.refund || 0); if (p.refund_for_items) up.status = "returned"; }
    if (Object.keys(up).length) { const { data } = await db.from("wb_orders").update(up).eq("id", order.id).select().single(); order = data || order; }
  }

  // Items: add on first sight; swap Amazon's category labels for real names when an email has them.
  const { data: items } = await db.from("wb_order_items").select("*").eq("order_id", order.id).order("created_at");
  const incoming = (p.items || []).filter((x: any) => x.name);
  if (!items?.length && incoming.length) {
    // A refund-only order: the refund is the best price we'll get for a single item.
    if (p.kind === "refund" && incoming.length === 1 && incoming[0].price == null && p.refund != null) incoming[0] = { ...incoming[0], price: Math.round(p.refund / (incoming[0].qty || 1) * 100) / 100 };
    await db.from("wb_order_items").insert(incoming.map((it: any) => {
      const r = matchRule(it.name, who, rules);
      return { order_id: order.id, name: it.name, qty: it.qty || 1, price: it.price, is_category: !!it.category, suggested_project_id: r?.project_id || null };
    }));
  } else if (items?.length && incoming.length && items.every((i: any) => i.is_category) && incoming.every((x: any) => !x.category)) {
    if (incoming.length === items.length) {
      for (let k = 0; k < items.length; k++) {
        const r = matchRule(incoming[k].name, who, rules);
        await db.from("wb_order_items").update({ name: incoming[k].name, is_category: false, suggested_project_id: items[k].suggested_project_id || r?.project_id || null }).eq("id", items[k].id);
      }
    } else if (items.every((i: any) => !i.project_id)) {
      await db.from("wb_order_items").delete().eq("order_id", order.id);
      await db.from("wb_order_items").insert(incoming.map((it: any) => ({ order_id: order.id, name: it.name, qty: it.qty || 1, price: it.price, is_category: false, suggested_project_id: matchRule(it.name, who, rules)?.project_id || null })));
    }
  }
  // Later emails can carry a price the first one didn't: fill blanks by matching names, never overwrite.
  if (items?.length && incoming.some((x: any) => x.price != null)) {
    for (const it of items) {
      if (it.price != null) continue;
      const m = incoming.find((x: any) => x.price != null && String(x.name).toLowerCase() === String(it.name).toLowerCase()) || (items.length === 1 && incoming.length === 1 && incoming[0].price != null ? incoming[0] : null);
      if (m) await db.from("wb_order_items").update({ price: m.price }).eq("id", it.id);
    }
  }
  const detail = p.kind === "refund" ? `Refund $${Number(p.refund || 0).toFixed(2)}` : (p.eta_text || null);
  await db.from("wb_order_events").insert({ order_id: order.id, kind: p.kind, at, detail });
  return order;
}
function addDays(iso: string, n: number) { const d = new Date(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

async function handleParsed(r: any, m: { id: string; received: string; from: string; to: string; subject: string; forwarder: string[] }, settings: any, rules: any[]) {
  const people = settings.people || [];
  const base = { provider_msg_id: m.id, received_at: m.received, from_addr: r.from || m.from, to_addr: r.to || m.to, subject: r.subject || m.subject, store: r.store || r.template || null, kind: r.kind || null };
  if (r.ignore) return db.from("wb_mail").insert({ ...base, status: "ignored" });
  if (r.error) return db.from("wb_mail").insert({ ...base, status: "unreadable", error: r.error, body_text: String(r.body || "").slice(0, 20000) });
  // Who: the address the store wrote to; for hand-forwarded mail, whoever forwarded it.
  const who = whoFor(people, r.forwarded ? m.forwarder : emailsIn(r.to || m.to), whoFor(people, m.forwarder));
  let first: any = null;
  for (const part of (r.orders || [r])) { const o = await saveOrder({ ...r, ...part }, who, m.received, settings, rules); first = first || o; }
  return db.from("wb_mail").insert({ ...base, status: "parsed", order_id: first.id });
}

async function sync() {
  const { data: settings } = await db.from("wb_settings").select("*").eq("id", 1).single();
  const { data: rules } = await db.from("wb_rules").select("*");
  const started = Date.now();
  let seen = 0, saved = 0, ignored = 0, unreadable = 0;
  try {
    const { acct, fid } = await zohoAccountAndFolder(settings.zoho_folder || "Workbench");
    const list = await zget(`/api/accounts/${acct}/messages/view?` + new URLSearchParams({ folderId: fid, limit: "50", start: "1", includeto: "true", sortorder: "false" }));
    const msgs = (list || []).filter((x: any) => x.messageId);
    const ids = msgs.map((x: any) => String(x.messageId));
    const { data: done } = ids.length ? await db.from("wb_mail").select("provider_msg_id").in("provider_msg_id", ids) : { data: [] };
    const doneSet = new Set((done || []).map((d: any) => d.provider_msg_id));
    const fresh = msgs.filter((x: any) => !doneSet.has(String(x.messageId))).sort((a: any, b: any) => Number(a.receivedTime) - Number(b.receivedTime));
    for (const x of fresh.slice(0, 40)) {
      if (Date.now() - started > 100000) break;
      seen++;
      const content = await zget(`/api/accounts/${acct}/folders/${fid}/messages/${x.messageId}/content`);
      const html = content?.content || "";
      const meta = { id: String(x.messageId), received: new Date(Number(x.receivedTime) || Date.now()).toISOString(), from: decode(x.fromAddress || x.sender || ""), to: decode(x.toAddress || ""), subject: decode(x.subject || ""), forwarder: emailsIn(x.fromAddress || "") };
      const r = parseEmail({ from: meta.from, to: meta.to, subject: meta.subject, html });
      await handleParsed(r, meta, settings, rules || []);
      if (r.ignore) ignored++; else if (r.error) unreadable++; else saved++;
    }
    await db.rpc("wb_autoclose", { days: 45 });
    const result = `Checked ${seen} new email${seen === 1 ? "" : "s"}: ${saved} order update${saved === 1 ? "" : "s"}, ${ignored} skipped, ${unreadable} couldn't read`;
    await db.from("wb_settings").update({ last_sync: new Date().toISOString(), last_result: result, last_error: null, zoho_connected: true }).eq("id", 1);
    return { ok: true, result, seen, saved, ignored, unreadable };
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    await db.from("wb_settings").update({ last_sync: new Date().toISOString(), last_error: msg }).eq("id", 1);
    return { ok: false, error: msg };
  }
}

// Re-run templates on saved unreadable emails (after a template is improved). No Zoho call.
async function reparse() {
  const { data: settings } = await db.from("wb_settings").select("*").eq("id", 1).single();
  const { data: rules } = await db.from("wb_rules").select("*");
  const { data: rows } = await db.from("wb_mail").select("*").eq("status", "unreadable").not("body_text", "is", null).order("received_at").limit(100);
  let fixed = 0;
  for (const row of rows || []) {
    const r = parseEmail({ from: row.from_addr, to: row.to_addr, subject: row.subject, text: row.body_text });
    if (r.error || r.ignore) continue;
    const who = whoFor(settings.people || [], emailsIn(r.to || row.to_addr || ""));
    let order: any = null;
    for (const part of (r.orders || [r])) { const o = await saveOrder({ ...r, ...part }, who, row.received_at || new Date().toISOString(), settings, rules || []); order = order || o; }
    await db.from("wb_mail").update({ status: "parsed", order_id: order.id, error: null, body_text: null, store: r.store, kind: r.kind }).eq("id", row.id);
    fixed++;
  }
  return { ok: true, fixed };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*\/workbench-mail/, "") || "/";

  if (path === "/tick") {
    const { data: ok } = await db.rpc("wb_tick_ok", { k: req.headers.get("x-wb-key") || "" });
    if (!ok) return json({ error: "forbidden" }, 403);
    const body = await req.json().catch(() => ({}));
    if (body?.reparse) return json(await reparse()); // maintenance: re-run templates on saved emails
    if (!(await getPriv("zoho_refresh"))) return json({ ok: true, skipped: "not connected" });
    return json(await sync());
  }

  if (path === "/oauth/callback") {
    const code = url.searchParams.get("code"), state = url.searchParams.get("state");
    const saved = await getPriv("zoho_oauth_state");
    if (!code || !state || !saved || JSON.parse(saved).state !== state || JSON.parse(saved).exp < Date.now()) return Response.redirect(APP_URL + "#/sources?zoho=failed", 302);
    const accounts = url.searchParams.get("accounts-server") || "https://accounts.zoho.com";
    if (!/^https:\/\/accounts\.zoho(?:cloud)?\.[a-z.]+$/.test(accounts)) return Response.redirect(APP_URL + "#/sources?zoho=failed", 302);
    const r = await fetch(`${accounts}/oauth/v2/token?` + new URLSearchParams({ code, client_id: ZOHO_ID, client_secret: ZOHO_SECRET, redirect_uri: REDIRECT, grant_type: "authorization_code" }), { method: "POST" });
    const j = await r.json();
    if (!j.refresh_token) return Response.redirect(APP_URL + "#/sources?zoho=failed", 302);
    const loc = (url.searchParams.get("location") || "us").toLowerCase();
    await setPriv("zoho_refresh", j.refresh_token);
    await setPriv("zoho_accounts_server", accounts);
    await setPriv("zoho_mail_host", MAIL_HOSTS[loc] || MAIL_HOSTS.us);
    await setPriv("zoho_access", JSON.stringify({ token: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000, host: MAIL_HOSTS[loc] || MAIL_HOSTS.us }));
    await db.from("wb_private").delete().in("key", ["zoho_oauth_state", "zoho_account"]);
    await db.from("wb_settings").update({ zoho_connected: true, last_error: null }).eq("id", 1);
    return Response.redirect(APP_URL + "#/sources?zoho=connected", 302);
  }

  // Everything below needs a signed-in household member.
  const me = await member(req);
  if (!me) return json({ error: "Sign in as a Workbench member" }, 401);

  if (path === "/oauth/start") {
    if (!ZOHO_ID || !ZOHO_SECRET) return json({ error: "Add ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET to the function's secrets first." }, 400);
    const state = crypto.randomUUID();
    await setPriv("zoho_oauth_state", JSON.stringify({ state, exp: Date.now() + 10 * 60000 }));
    const auth = "https://accounts.zoho.com/oauth/v2/auth?" + new URLSearchParams({ scope: SCOPES, client_id: ZOHO_ID, response_type: "code", access_type: "offline", prompt: "consent", redirect_uri: REDIRECT, state });
    return json({ url: auth });
  }
  if (path === "/disconnect") {
    await db.from("wb_private").delete().like("key", "zoho%");
    await db.from("wb_settings").update({ zoho_connected: false }).eq("id", 1);
    return json({ ok: true });
  }
  if (path === "/sync") return json(await sync());
  if (path === "/reparse") return json(await reparse());
  if (path === "/folder") { // folder name changed: forget the cached id
    await db.from("wb_private").delete().like("key", "zoho_folder:%");
    return json({ ok: true });
  }
  if (path === "/status") return json({ ok: true, templates: TEMPLATES.map(t => ({ id: t.id, store: t.store, reads: t.reads })), version: TEMPLATE_VERSION, redirect: REDIRECT, secrets: !!(ZOHO_ID && ZOHO_SECRET) });
  return json({ error: "not found" }, 404);
});
