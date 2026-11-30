import { programCard } from "./program.js";
import { S, esc, mount, money, projectStats, projectTasks, space, colorOf, parseDay, today, addDays, fmtDay, save, toast, route, hasMod, project } from "./app.js";

const STATUS = { planning: ["Planning", "p-info"], active: ["Active", "p-good"], waiting: ["Waiting", "p-warn"], done: ["Done", "p-plain"], archived: ["Archived", "p-plain"] };
export const statusPill = s => { const [l, c] = STATUS[s] || STATUS.active; return `<span class="pill ${c}">${l}</span>`; };

export function projectCard(p) {
  const st = projectStats(p);
  const money_ = hasMod(p, "budget") && p.budget ? `${money(st.spent)} of ${money(p.budget)}` : st.spent ? money(st.spent) + " spent" : "";
  return `<a class="pcard" href="#/p/${p.id}">
    <div class="spread" style="align-items:flex-start"><div style="font-weight:600">${esc(p.name)}</div>${statusPill(p.status)}</div>
    <div class="small muted" style="margin-top:6px">${st.next ? "Next: " + esc(st.next.title) : st.total ? "All tasks done" : "No tasks yet"}</div>
    <div class="bar" style="margin-top:12px"><i style="width:${st.pct}%;background:${colorOf(p)}"></i></div>
    <div class="spread small muted" style="margin-top:8px"><span>${st.pct}% · ${st.done} of ${st.total} tasks</span><span>${money_}</span></div>
  </a>`;
}

function dueOf(t) { return t.due_date ? parseDay(t.due_date) : t.start_date ? addDays(parseDay(t.start_date), Math.max(0, (t.duration_days || 1) - 1)) : null; }

export function renderHome(spaceId) {
  const sp = spaceId ? space(spaceId) : null;
  const live = S.projects.filter(p => !["done", "archived"].includes(p.status) && (!sp || p.space_id === sp.id));
  const end = addDays(today(), 7);
  const week = S.tasks.filter(t => t.status !== "done" && live.some(p => p.id === t.project_id))
    .map(t => ({ t, due: dueOf(t) }))
    .filter(x => x.t.status === "doing" || (x.due && x.due <= end))
    .sort((a, b) => (a.due || end) - (b.due || end)).slice(0, 14);
  const now = new Date(); const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthOrders = S.orders.filter(o => new Date(o.ordered_at || o.created_at) >= monthStart).map(o => o.id);
  const spentMonth = S.items.filter(i => monthOrders.includes(i.order_id)).reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.qty) || 1), 0)
    + S.expenses.filter(e => e.kind === "expense" && parseDay(e.spent_on) >= monthStart).reduce((s, e) => s + Number(e.amount), 0);
  const arriving = S.orders.filter(o => ["ordered", "shipped", "out_for_delivery"].includes(o.status)).length;
  const overdue = week.filter(x => x.due && x.due < today()).length;
  const hour = now.getHours();
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const spaces = sp ? [sp] : S.spaces;

  mount(`
  <header class="spread" style="align-items:flex-end">
    <div><div class="small muted">${now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</div>
    <h1 style="margin-top:4px">${sp ? esc(sp.name) : `${hello}, ${esc(S.me)}`}</h1></div>
    <div class="row"><button class="btn" id="newProg">+ New program</button><a class="btn primary" href="#/new${sp ? "?space=" + sp.id : ""}">+ New project</a></div>
  </header>
  <section class="stats" aria-label="Overview">
    <div class="card stat"><div class="l">Active projects</div><div class="v">${live.length}</div><div class="s">${sp ? "in " + esc(sp.name) : "across " + S.spaces.length + " spaces"}</div></div>
    <div class="card stat"><div class="l">Due this week</div><div class="v">${week.length}</div><div class="s">${overdue ? overdue + " overdue" : "none overdue"}</div></div>
    <div class="card stat"><div class="l">Spent this month</div><div class="v">${money(spentMonth)}</div><div class="s">orders + expenses</div></div>
    <a class="card stat" href="#/buy" style="text-decoration:none;color:inherit"><div class="l">Orders on the way</div><div class="v">${arriving}</div><div class="s">${S.items.filter(i => !i.project_id && !i.cost_center_id && !i.household).length} need a project</div></a>
  </section>
  <section class="spaces" aria-label="Spaces">
    ${spaces.map(s => {
      const ps = live.filter(p => p.space_id === s.id && !S.programs.some(g => g.id === p.program_id));
      const gs = S.programs.filter(g => g.space_id === s.id && !["done", "archived"].includes(g.status));
      return `<div class="stack">
        <div class="spread"><h2 class="row" style="gap:10px"><span class="dot" style="width:12px;height:12px;background:${s.color}"></span>${esc(s.name)}</h2>
        <a class="small" href="#/new?space=${s.id}">+ Add</a></div>
        ${gs.map(programCard).join("")}${ps.map(projectCard).join("")}${!ps.length && !gs.length ? `<div class="empty small">No active projects</div>` : ""}
      </div>`;
    }).join("")}
  </section>
  <section class="card" aria-label="This week">
    <div class="spread"><h2>This week${sp ? "" : ", across everything"}</h2><span class="small muted">Doing now, or due in the next 7 days</span></div>
    ${week.length ? week.map(({ t, due }) => { const p = project(t.project_id); const late = due && due < today();
      return `<div class="trow"><input type="checkbox" aria-label="Mark ${esc(t.title)} done" data-done="${t.id}">
        <a href="#/p/${p.id}" style="text-decoration:none;color:inherit"><div style="font-weight:500">${esc(t.title)}</div><div class="small muted row" style="gap:6px"><span class="dot" style="width:8px;height:8px;background:${colorOf(p)}"></span>${esc(p.name)}</div></a>
        <span class="small" style="color:${late ? "var(--bad)" : "var(--ink2)"};font-weight:${late ? 600 : 400}">${t.status === "doing" && !due ? "Doing" : due ? (late ? "Overdue · " : "") + fmtDay(due, { weekday: "short", month: "short", day: "numeric" }) : ""}</span></div>`; }).join("")
      : `<div class="empty small" style="margin-top:12px">Nothing due this week. Give tasks a date or move one to Doing and it shows up here.</div>`}
  </section>
  ${S.projects.some(p => p.status === "done") && !sp ? `<details class="card"><summary style="cursor:pointer;font-weight:600">Finished projects (${S.projects.filter(p => p.status === "done").length})</summary><div class="spaces" style="margin-top:14px">${S.projects.filter(p => p.status === "done").map(projectCard).join("")}</div></details>` : ""}
  `, sp ? "space:" + sp.id : "#/", async main => {
    main.querySelector("#newProg").onclick = async () => { const { programDialog } = await import("./program.js"); programDialog({ space_id: sp?.id || S.spaces.find(s => /side/i.test(s.name))?.id || S.spaces[0]?.id }); };
    main.querySelectorAll("[data-done]").forEach(cb => cb.onchange = async () => {
      const t = S.tasks.find(x => x.id === cb.dataset.done);
      const row = await save("wb_tasks", { id: t.id, status: "done", done_at: new Date().toISOString() });
      Object.assign(t, row); toast("Done: " + t.title); route();
    });
  });
}
