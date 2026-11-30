import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { renderHome } from "./home.js";
import { renderProject } from "./project.js";
import { renderSetup } from "./setup.js";
import { renderProcure } from "./procure.js";
import { renderSources } from "./sources.js";
import { renderSettings } from "./settings.js";
import { renderInventory, renderItem, reloadInv } from "./inventory.js";
import { renderScan, stopScan } from "./scan.js";
import { renderProgram } from "./program.js";

export const SB_URL = "https://htkbjbfjipbrzidnafrs.supabase.co";
export const sb = createClient(SB_URL, "sb_publishable_XhiTniGMnL449MnIPNAGtw_7Hvi_T9i", {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "workbench-auth" }
});
export const FN = SB_URL + "/functions/v1/workbench-mail";

// ---------- state ----------
export const S = {
  user: null, me: null, spaces: [], programs: [], projects: [], tasks: [], orders: [], items: [], events: [], rules: [],
  parts: [], hours: [], expenses: [], entries: [], members: [], costCenters: [], settings: null, mail: [], locs: null, inv: null, moves: [], loaded: false
};

// ---------- helpers ----------
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
export function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("show"), 2600); }
export const money = (n, d = 0) => n == null || isNaN(n) ? "—" : "$" + Number(n).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
export const money2 = n => money(n, 2);
const pad = n => String(n).padStart(2, "0");
export const ymd = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
export const parseDay = s => { if (!s) return null; const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d, 12); };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const dayDiff = (a, b) => Math.round((parseDay(ymd(b)) - parseDay(ymd(a))) / 86400000);
export const fmtDay = (s, o = { month: "short", day: "numeric" }) => { const d = typeof s === "string" ? parseDay(s) : s; return d ? d.toLocaleDateString(undefined, o) : "—"; };
export const fmtWhen = iso => { if (!iso) return "—"; const d = new Date(iso); return d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) + " " + d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); };
export const today = () => parseDay(ymd(new Date()));
export function uid() { return crypto.randomUUID(); }

export function space(id) { return S.spaces.find(s => s.id === id); }
export function project(id) { return S.projects.find(p => p.id === id); }
export function colorOf(p) { return space(p?.space_id)?.color || "#B5AFA3"; }
export function projectTasks(pid) { return S.tasks.filter(t => t.project_id === pid).sort((a, b) => a.sort - b.sort || (a.created_at < b.created_at ? -1 : 1)); }
export function hasMod(p, m) { return (p.modules || []).includes(m); }

// ---------- program cost centers ----------
// A cost center belongs to a program and collects spending shared by its projects (a tool, a
// subscription, a developer account). Order lines and expenses are charged to a project OR a cost center.
export const costCenter = id => (S.costCenters || []).find(c => c.id === id);
export const programCostCenters = gid => (S.costCenters || []).filter(c => c.program_id === gid).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
const lineCost = i => (Number(i.price) || 0) * (Number(i.qty) || 1);
export function costCenterStats(cc) {
  const items = S.items.filter(i => i.cost_center_id === cc.id);
  const ex = S.expenses.filter(e => e.cost_center_id === cc.id && e.kind === "expense");
  const spent = items.reduce((s, i) => s + lineCost(i), 0) + ex.reduce((s, e) => s + Number(e.amount), 0);
  const projects = S.projects.filter(p => p.program_id === cc.program_id && p.status !== "archived");
  return { items, ex, spent, projects, each: cc.split === "even" && projects.length ? spent / projects.length : 0 };
}
// A charge target in a <select>: a project id, or "cc:<id>" for a cost center.
export const chargeValue = x => x?.cost_center_id ? "cc:" + x.cost_center_id : (x?.project_id || "");
export const parseCharge = v => String(v || "").startsWith("cc:") ? { project_id: null, cost_center_id: v.slice(3) } : { project_id: v || null, cost_center_id: null };
export const chargeName = x => x?.cost_center_id ? (costCenter(x.cost_center_id)?.name || "Cost center") : (project(x?.project_id)?.name || "");
export function chargeOptions(sel, blank = "No project") {
  const live = S.projects.filter(p => !["archived"].includes(p.status));
  const ccs = (S.costCenters || []).map(c => ({ c, g: (S.programs || []).find(g => g.id === c.program_id) })).filter(x => x.g && x.g.status !== "archived");
  return `<option value="">${esc(blank)}</option>` + S.spaces.map(s => { const ps = live.filter(p => p.space_id === s.id); return ps.length ? `<optgroup label="${esc(s.name)}">${ps.map(p => `<option value="${p.id}" ${sel === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</optgroup>` : ""; }).join("")
    + (ccs.length ? `<optgroup label="Shared cost centers">${ccs.map(({ c, g }) => `<option value="cc:${c.id}" ${sel === "cc:" + c.id ? "selected" : ""}>${esc(g.name)} · ${esc(c.name)}</option>`).join("")}</optgroup>` : "");
}

export function projectStats(p) {
  const ts = projectTasks(p.id);
  const done = ts.filter(t => t.status === "done").length;
  const items = S.items.filter(i => i.project_id === p.id);
  const ordered = items.reduce((s, i) => s + lineCost(i), 0);
  const ex = S.expenses.filter(e => e.project_id === p.id);
  const direct = ordered + ex.filter(e => e.kind === "expense").reduce((s, e) => s + Number(e.amount), 0);
  // This project's even share of its program's shared cost centers.
  const shares = p.program_id && p.status !== "archived" ? programCostCenters(p.program_id).filter(c => c.split === "even").map(c => ({ c, amt: costCenterStats(c).each })).filter(x => x.amt) : [];
  const shared = shares.reduce((s, x) => s + x.amt, 0);
  const spent = direct + shared;
  const income = ex.filter(e => e.kind === "income").reduce((s, e) => s + Number(e.amount), 0);
  const minutes = S.hours.filter(h => h.project_id === p.id).reduce((s, h) => s + h.minutes, 0);
  const next = ts.find(t => t.status === "doing") || ts.find(t => t.status === "todo");
  return { total: ts.length, done, pct: ts.length ? Math.round(done / ts.length * 100) : 0, spent, direct, shared, shares, income, minutes, next };
}

// The household's days off (Daniel's work holidays).
export function holidays(year) {
  const nth = (m, dow, n) => { const d = new Date(year, m, 1, 12); let c = 0; while (true) { if (d.getDay() === dow && ++c === n) return new Date(d); d.setDate(d.getDate() + 1); } };
  const last = (m, dow) => { const d = new Date(year, m + 1, 0, 12); while (d.getDay() !== dow) d.setDate(d.getDate() - 1); return d; };
  const tg = nth(10, 4, 4);
  let j4 = new Date(year, 6, 4, 12); if (j4.getDay() === 0) j4 = new Date(year, 6, 5, 12);
  const list = [[tg, "Thanksgiving"], [addDays(tg, 1), "Day after Thanksgiving"], [new Date(year, 11, 24, 12), "Christmas Eve"], [new Date(year, 11, 25, 12), "Christmas"],
    [new Date(year, 11, 31, 12), "New Year's Eve"], [new Date(year, 0, 1, 12), "New Year's Day"], [last(4, 1), "Memorial Day"], [nth(8, 1, 1), "Labor Day"], [j4, "4th of July"]];
  return list.map(([d, name]) => ({ day: ymd(d), name }));
}
export function holidayMap(fromYear, toYear) { const m = {}; for (let y = fromYear; y <= toYear; y++) for (const h of holidays(y)) m[h.day] = h.name; return m; }

// ---------- modules ----------
export const MODULES = [
  { g: "Money", id: "budget", name: "Budget", desc: "Planned vs. spent, from orders and expenses" },
  { g: "Money", id: "income", name: "Income & invoices", desc: "Money in, and profit per project" },
  { g: "Money", id: "mileage", name: "Mileage", desc: "Trips logged with miles", generic: { fields: ["title", "date", "num"], num: "Miles", title: "Trip" } },
  { g: "Time", id: "hours", name: "Hours", desc: "Time logged per task, totals by week" },
  { g: "Time", id: "milestones", name: "Milestones", desc: "Key dates shown on every view" },
  { g: "Time", id: "deps", name: "Dependencies", desc: "What has to finish before a task can start" },
  { g: "Time", id: "recurring", name: "Recurring tasks", desc: "Repeat every so many days", generic: { fields: ["title", "date", "num"], num: "Every (days)", date: "Next due", title: "Task", recurring: true } },
  { g: "Time", id: "risks", name: "Risks & blockers", desc: "What could slip, and what is stuck now", generic: { fields: ["title", "status", "body"], status: ["Open", "Watching", "Cleared"], title: "Risk or blocker" } },
  { g: "Stuff", id: "parts", name: "Parts & materials", desc: "Qty, vendor, needed → ordered → received" },
  { g: "Stuff", id: "shopping", name: "Shopping list", desc: "Parts still needed, grouped by store" },
  { g: "Stuff", id: "gear", name: "Gear checklist", desc: "A pack list you check off", generic: { fields: ["title", "check"], title: "Item" } },
  { g: "Stuff", id: "printq", name: "Print queue", desc: "3D print files, filament and print time", generic: { fields: ["title", "num", "status", "body"], num: "Hours", status: ["Queued", "Printing", "Done", "Failed"], title: "Print" } },
  { g: "Software", id: "releases", name: "Releases", desc: "Versions, builds and changelog", generic: { fields: ["title", "date", "status", "body"], status: ["Planned", "In TestFlight", "Released"], title: "Version" } },
  { g: "Software", id: "bugs", name: "Bugs & features", desc: "Backlog with priority", generic: { fields: ["title", "status", "num", "body"], status: ["Open", "In progress", "Fixed", "Won't fix"], num: "Priority (1–3)", title: "Bug or feature" } },
  { g: "Records", id: "contacts", name: "Vendors & contacts", desc: "Who you called, quotes, phone numbers", generic: { fields: ["title", "body"], title: "Name", body: "Phone, email, quote, notes" } },
  { g: "Records", id: "warranty", name: "Warranties & manuals", desc: "What's covered and until when", generic: { fields: ["title", "date", "body"], date: "Expires", title: "Item" } },
  { g: "Records", id: "permits", name: "Permits & inspections", desc: "Status, dates, inspector notes", generic: { fields: ["title", "status", "date", "body"], status: ["Needed", "Applied", "Approved", "Passed"], title: "Permit or inspection" } },
  { g: "Records", id: "notes", name: "Notes", desc: "A running log for the project", generic: { fields: ["title", "date", "body"], title: "Note" } }
];
export const METHODS = [
  { id: "board", glyph: "▦", name: "Board", desc: "To do, Doing, Done columns. Drag cards across.", good: "repairs, chores, client jobs", accent: "#2F6DB0" },
  { id: "cpm", glyph: "◆", name: "Critical path", desc: "Tasks with durations and links. Shows the chain that sets your finish date and where you have slack.", good: "app releases, launches", accent: "#C25A14" },
  { id: "gantt", glyph: "▬", name: "Gantt / waterfall", desc: "Phases on a calendar, one after another, with waits and days off shown.", good: "building and making things", accent: "#2C7A55" },
  { id: "list", glyph: "☰", name: "Checklist", desc: "One simple list, grouped by section.", good: "shoot prep, packing, errands", accent: "#4A4741" }
];

// ---------- data ----------
export async function loadAll() {
  const q = (t, o) => { let r = sb.from(t).select("*"); if (o) r = r.order(o); return r; };
  const res = await Promise.all([
    q("wb_spaces", "sort"), q("wb_projects", "sort"), q("wb_tasks", "sort"), q("wb_orders"), q("wb_order_items", "created_at"),
    q("wb_order_events", "at"), q("wb_rules"), q("wb_parts", "created_at"), q("wb_hours", "worked_on"), q("wb_expenses", "spent_on"),
    q("wb_entries", "created_at"), q("wb_members"), sb.from("wb_settings").select("*").eq("id", 1).maybeSingle(),
    sb.from("wb_mail").select("id,received_at,from_addr,subject,store,kind,status,error,order_id").neq("status", "ignored").order("received_at", { ascending: false }).limit(200),
    q("wb_programs", "sort"), q("wb_cost_centers", "sort")
  ]);
  const err = res.find(r => r.error); if (err) throw err.error;
  [S.spaces, S.projects, S.tasks, S.orders, S.items, S.events, S.rules, S.parts, S.hours, S.expenses, S.entries, S.members] = res.slice(0, 12).map(r => r.data || []);
  S.settings = res[12].data; S.mail = res[13].data || []; S.programs = res[14].data || []; S.costCenters = res[15].data || [];
  S.orders.sort((a, b) => (b.ordered_at || b.created_at).localeCompare(a.ordered_at || a.created_at));
  try { await reloadInv(); } catch (e) { console.warn("inventory", e); }
  S.loaded = true;
}

export async function save(table, row) {
  const { data, error } = row.id && !row._new
    ? await sb.from(table).update(strip(row)).eq("id", row.id).select().single()
    : await sb.from(table).insert(strip(row)).select().single();
  if (error) { toast("Couldn't save: " + error.message); throw error; }
  return data;
}
export async function remove(table, id) {
  const { error } = await sb.from(table).delete().eq("id", id);
  if (error) { toast("Couldn't delete: " + error.message); throw error; }
}
function strip(r) { const o = { ...r }; delete o._new; return o; }
export async function callFn(path, body) {
  const { data: { session } } = await sb.auth.getSession();
  const r = await fetch(FN + path, { method: "POST", headers: { "content-type": "application/json", Authorization: "Bearer " + session?.access_token }, body: JSON.stringify(body || {}) });
  return r.json();
}
export async function refresh() { await loadAll(); route(); }

// ---------- dialog ----------
export function openDialog(html, onMount) {
  const d = $("#dlg"); d.innerHTML = html; d.showModal();
  d.onclick = e => { if (e.target === d) d.close(); };
  $$("[data-close]", d).forEach(b => b.onclick = () => d.close());
  onMount?.(d);
  return d;
}
export const closeDialog = () => $("#dlg").close();

// ---------- shell ----------
const NAV = [["#/", "Home"], ["#/buy", "Procurement"], ["#/inv", "Inventory"], ["#/scan", "Scan"], ["#/sources", "Sources & rules"], ["#/settings", "Settings"]];
export function shell(inner, active) {
  const open = S.items.filter(i => !i.project_id && !i.cost_center_id && !i.household).length;
  const bad = S.mail.filter(m => m.status === "unreadable").length;
  const stock = S.items.filter(i => !i.inv_status && ["delivered", "checked_in"].includes(S.orders.find(o => o.id === i.order_id)?.status)).length;
  return `<div class="shell">
  <nav class="side" aria-label="Main">
    <a class="brand" href="#/"><i>B</i>Benchwright</a>
    <div class="nav">${NAV.map(([h, n]) => `<a href="${h}" class="${active === h ? "on" : ""}"><span>${n}</span>${h === "#/buy" && open ? `<span class="badge">${open}</span>` : h === "#/sources" && bad ? `<span class="badge">${bad}</span>` : h === "#/inv" && stock ? `<span class="badge" title="To put away">${stock}</span>` : ""}</a>`).join("")}</div>
    <div class="nav"><div class="lbl">Spaces</div>
      ${S.spaces.map(s => `<a href="#/space/${s.id}" class="${active === "space:" + s.id ? "on" : ""}"><span class="row" style="gap:10px"><span class="dot" style="background:${s.color}"></span>${esc(s.name)}</span><span class="n">${S.projects.filter(p => p.space_id === s.id && !["done", "archived"].includes(p.status)).length}</span></a>`
        + S.programs.filter(g => g.space_id === s.id && g.status !== "archived").map(g => `<a href="#/prog/${g.id}" class="sub ${active === "prog:" + g.id ? "on" : ""}"><span>${esc(g.name)}</span><span class="n">${S.projects.filter(p => p.program_id === g.id && !["done", "archived"].includes(p.status)).length}</span></a>`).join("")).join("")}
      <a href="#/new"><span>+ New project</span></a>
    </div>
    <div class="me">Signed in as ${esc(S.me)}<br><button id="signout">Sign out</button></div>
  </nav>
  <main class="main" id="main">${inner}</main>
  <nav class="tabs" aria-label="Tabs">${[["#/", "Home"], ["#/buy", "Orders"], ["#/inv", "Inventory"], ["#/scan", "Scan"]].map(([h, n]) => `<a href="${h}" class="${active === h ? "on" : ""}">${n}</a>`).join("")}</nav>
  </div>`;
}
export function mount(html, active, after) {
  $("#app").innerHTML = shell(html, active);
  const so = $("#signout"); if (so) so.onclick = async () => { await sb.auth.signOut(); location.hash = "#/"; renderLogin(); };
  after?.($("#main"));
}

// ---------- router ----------
export function go(h) { if (location.hash === h) route(); else location.hash = h; }
export function route() {
  if (!S.user || !S.loaded) return;
  const h = location.hash || "#/";
  const [path, qs] = h.slice(1).split("?");
  const params = new URLSearchParams(qs || "");
  const parts = path.split("/").filter(Boolean);
  if (parts[0] !== "scan") stopScan();
  try {
    if (!parts.length) return renderHome();
    if (parts[0] === "space") return renderHome(parts[1]);
    if (parts[0] === "p" && parts[2] === "edit") return renderSetup(parts[1]);
    if (parts[0] === "p") return renderProject(parts[1], params.get("view"));
    if (parts[0] === "new") return renderSetup(null, params.get("space"), params.get("program"));
    if (parts[0] === "prog") return renderProgram(parts[1], params);
    if (parts[0] === "buy") return renderProcure(params);
    if (parts[0] === "sources") return renderSources(params);
    if (parts[0] === "settings") return renderSettings();
    if (parts[0] === "inv") return renderInventory(params);
    if (parts[0] === "loc") return renderInventory(new URLSearchParams({ loc: decodeURIComponent(parts[1] || "") }));
    if (parts[0] === "i") return renderItem(parts[1]);
    if (parts[0] === "scan") return renderScan(params);
    renderHome();
  } catch (e) { console.error(e); mount(`<div class="empty">Something went wrong: ${esc(e.message)}</div>`); }
}
window.addEventListener("hashchange", route);

// ---------- auth ----------
function renderLogin(msg = "", mode = "in") {
  const up = mode === "up";
  $("#app").innerHTML = `<form class="login" id="lf">
    <div class="brand" style="padding:0;color:var(--ink)"><i>B</i>Benchwright</div>
    <p class="muted" style="margin:0">${up ? "Create your account with the email you were invited with." : "Projects for the house, hobbies and side business."}</p>
    <label class="f">Email<input class="i" id="em" type="email" autocomplete="username" required></label>
    <label class="f">Password<input class="i" id="pw" type="password" autocomplete="${up ? "new-password" : "current-password"}" minlength="8" required></label>
    <button class="btn primary" type="submit">${up ? "Create account" : "Sign in"}</button>
    <div class="err" id="lerr">${esc(msg)}</div>
    <div class="row small"><a href="#" id="swap">${up ? "I already have an account" : "First time? Create an account"}</a>${up ? "" : `<a href="#" id="forgot">Forgot password</a>`}</div>
  </form>`;
  $("#swap").onclick = e => { e.preventDefault(); renderLogin("", up ? "in" : "up"); };
  const fg = $("#forgot"); if (fg) fg.onclick = async e => { e.preventDefault(); const em = $("#em").value.trim(); if (!em) { $("#lerr").textContent = "Type your email first."; return; } await sb.auth.resetPasswordForEmail(em, { redirectTo: location.origin + location.pathname }); $("#lerr").textContent = "Check your email for a reset link."; };
  $("#lf").onsubmit = async e => {
    e.preventDefault();
    const btn = e.target.querySelector("button"); btn.disabled = true;
    const email = $("#em").value.trim(), password = $("#pw").value;
    const r = up ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } }) : await sb.auth.signInWithPassword({ email, password });
    btn.disabled = false;
    if (r.error) { $("#lerr").textContent = r.error.message; return; }
    if (up && !r.data.session) { renderLogin("Check your email to confirm the account, then sign in."); return; }
    await start(r.data.user);
  };
}

async function start(user) {
  S.user = user;
  $("#app").innerHTML = `<div class="boot">Loading Benchwright…</div>`;
  const { data: name, error } = await sb.rpc("wb_claim");
  if (error || !name) { await sb.auth.signOut(); S.user = null; renderLogin("This account isn't part of the Benchwright household. Ask Daniel to add your email in Settings."); return; }
  S.me = name;
  try { await loadAll(); } catch (e) { $("#app").innerHTML = `<div class="boot">Couldn't load: ${esc(e.message)}</div>`; return; }
  route();
}

async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (session) await start(session.user); else renderLogin();
  sb.auth.onAuthStateChange((ev, s) => {
    if (ev === "SIGNED_OUT") { S.user = null; S.loaded = false; renderLogin(); }
    if (ev === "PASSWORD_RECOVERY") {
      openDialog(`<form id="np"><div class="dh"><h2>Set a new password</h2></div><div class="db"><label class="f">New password<input class="i" id="npw" type="password" minlength="8" required></label></div><div class="df"><span></span><button class="btn primary">Save</button></div></form>`, d => {
        $("#np", d).onsubmit = async e => { e.preventDefault(); const { error } = await sb.auth.updateUser({ password: $("#npw", d).value }); toast(error ? error.message : "Password saved"); if (!error) d.close(); };
      });
    }
  });
  document.addEventListener("visibilitychange", async () => { if (document.visibilityState === "visible" && S.loaded && !$("#dlg").open) { try { await loadAll(); route(); } catch (e) { } } });
}
boot();
