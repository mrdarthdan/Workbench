// Programs: a group of related projects inside a space (e.g. every app in development),
// with one combined board and a roll-up of each project.
import { S, $, $$, esc, mount, project, space, projectTasks, projectStats, save, remove, toast, route, go, openDialog, closeDialog, fmtDay, METHODS, money, money2, programCostCenters, costCenterStats } from "./app.js";
import { statusPill } from "./home.js";
import { taskDialog, schedule } from "./project.js";

export const program = id => (S.programs || []).find(g => g.id === id);
export const programProjects = gid => S.projects.filter(p => p.program_id === gid && p.status !== "archived").sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));

// A distinct color per project inside a program, so cards on the combined board can be told apart.
const HUES = ["#2F6DB0", "#C25A14", "#2C7A55", "#8A4FB8", "#B0333A", "#1F8A99", "#9A7A14", "#5B6B7F", "#C2477E", "#4E7A1F", "#7A5230", "#3D52A3"];
export function projectHue(p) {
  if (!p?.program_id) return null;
  const k = programProjects(p.program_id).findIndex(x => x.id === p.id);
  return HUES[(k < 0 ? 0 : k) % HUES.length];
}

// Cards tagged "Feature 1", "New app 2"... rank first, across every project in the program.
const PRI = /^(feature|new app|priority|p)\s*(\d+)$/i;
export const priorityOf = t => { for (const x of t.tags || []) { const m = PRI.exec(String(x).trim()); if (m) return { label: x, n: Number(m[2]), kind: m[1].toLowerCase() }; } return null; };
const priRank = t => { const p = priorityOf(t); return p ? (p.kind === "new app" ? 100 : 0) + p.n : 1e6; };

export function programStats(g) {
  const ps = programProjects(g.id);
  const ts = S.tasks.filter(t => ps.some(p => p.id === t.project_id));
  const done = ts.filter(t => t.status === "done").length;
  return { ps, ts, total: ts.length, done, doing: ts.filter(t => t.status === "doing").length, pct: ts.length ? Math.round(done / ts.length * 100) : 0 };
}

export function programCard(g) {
  const st = programStats(g); const sp = space(g.space_id);
  return `<a class="pcard prog" href="#/prog/${g.id}" style="border-left:4px solid ${sp?.color || "#B5AFA3"}">
    <div class="spread" style="align-items:flex-start"><div><div class="tiny muted" style="font-weight:700;letter-spacing:.08em;text-transform:uppercase">Program</div><div style="font-weight:600;margin-top:2px">${esc(g.name)}</div></div>${statusPill(g.status)}</div>
    <div class="small muted" style="margin-top:6px">${st.ps.length} project${st.ps.length === 1 ? "" : "s"} · ${st.doing} doing now</div>
    <div class="bar" style="margin-top:12px"><i style="width:${st.pct}%;background:${sp?.color || "var(--biz)"}"></i></div>
    <div class="row" style="gap:4px;margin-top:10px">${st.ps.slice(0, 8).map(p => `<span class="tag" style="display:inline-flex;gap:5px;align-items:center"><span class="dot" style="width:7px;height:7px;background:${projectHue(p)}"></span>${esc(p.name)}</span>`).join("")}${st.ps.length > 8 ? `<span class="tag">+${st.ps.length - 8}</span>` : ""}</div>
    <div class="small muted" style="margin-top:8px">${st.pct}% · ${st.done} of ${st.total} tasks</div>
  </a>`;
}

const COLS = [["todo", "To do"], ["doing", "Doing"], ["done", "Done"]];

export function renderProgram(id, params) {
  const g = program(id);
  if (!g) { mount(`<div class="empty">That program doesn't exist anymore. <a href="#/">Go home</a></div>`); return; }
  const sp = space(g.space_id);
  const view = params.get("view") || "board";
  const only = params.get("only") || "";
  const st = programStats(g);
  const ps = st.ps;
  const link = o => { const q = new URLSearchParams({ view, ...(only ? { only } : {}), ...o }); [...q.keys()].forEach(k => { if (q.get(k) === "") q.delete(k); }); return `#/prog/${g.id}?${q}`; };
  const shown = st.ts.filter(t => !only || t.project_id === only)
    .sort((a, b) => priRank(a) - priRank(b) || ps.findIndex(p => p.id === a.project_id) - ps.findIndex(p => p.id === b.project_id) || a.sort - b.sort);
  const pri = st.ts.filter(t => t.status !== "done" && priorityOf(t)).sort((a, b) => priRank(a) - priRank(b));
  const card = t => { const p = project(t.project_id); const pr = priorityOf(t);
    const tags = (t.tags || []).filter(x => !PRI.test(String(x).trim()));
    return `<div class="kcard" draggable="true" data-task="${t.id}" role="button" tabindex="0" style="border-left:4px solid ${projectHue(p)}">
      <div class="row small" style="gap:6px;margin-bottom:5px;color:var(--ink2)"><span style="font-weight:600;color:${projectHue(p)}">${esc(p.name)}</span>${pr ? `<span class="pill p-warn" style="padding:1px 7px;font-size:11px">${esc(pr.label)}</span>` : ""}</div>
      <div class="t">${esc(t.title)}</div>${tags.length ? `<div class="tags">${tags.map(x => `<span class="tag">${esc(x)}</span>`).join("")}</div>` : ""}</div>`; };

  const boardHtml = `<div class="row" style="gap:6px;margin-bottom:12px">
      <a class="btn sm ${only ? "" : "primary"}" href="${link({ only: "" })}">All projects · ${st.ts.length}</a>
      ${ps.map(p => `<a class="btn sm ${only === p.id ? "primary" : ""}" href="${link({ only: p.id })}"><span class="dot" style="width:8px;height:8px;background:${projectHue(p)}"></span>${esc(p.name)} · ${projectTasks(p.id).length}</a>`).join("")}
    </div>
    <div class="board">${COLS.map(([k, n]) => { const list = shown.filter(t => t.status === k);
      return `<div class="col" data-col="${k}"><h3><span>${n}</span><span class="muted">${list.length}</span></h3>${list.map(card).join("") || `<div class="small muted" style="padding:4px">Nothing here</div>`}
      <button class="addline" data-add="${k}">+ Add</button></div>`; }).join("")}</div>`;

  const rollHtml = `<div class="card scroll-x"><table class="t" style="min-width:720px"><thead><tr><th>Project</th><th>Tracked as</th><th style="min-width:160px">Progress</th><th>Doing</th><th>Next</th><th style="text-align:right">Finish</th></tr></thead><tbody>
    ${ps.map(p => { const s = projectStats(p); const m = METHODS.find(x => x.id === p.method);
      const doing = projectTasks(p.id).filter(t => t.status === "doing").length;
      let fin = p.target_date ? fmtDay(p.target_date) : "—";
      if (!p.target_date && ["cpm", "gantt"].includes(p.method)) { const sch = schedule(p); if (sch.ts.length) fin = fmtDay(sch.date(Math.max(0, sch.end - 1))) + ' <span class="tiny muted">est.</span>'; }
      return `<tr><td><a href="#/p/${p.id}" style="font-weight:600;color:var(--ink)"><span class="dot" style="display:inline-block;width:9px;height:9px;margin-right:7px;background:${projectHue(p)}"></span>${esc(p.name)}</a></td>
        <td class="small"><span style="color:${m?.accent}">${m?.glyph || ""}</span> ${esc(m?.name || p.method)}</td>
        <td><div class="bar"><i style="width:${s.pct}%;background:${projectHue(p)}"></i></div><div class="tiny muted" style="margin-top:4px">${s.done} of ${s.total} · ${s.pct}%</div></td>
        <td>${doing}</td><td class="small">${s.next ? esc(s.next.title.length > 60 ? s.next.title.slice(0, 58) + "…" : s.next.title) : '<span class="muted">—</span>'}</td><td class="small" style="text-align:right">${fin}</td></tr>`; }).join("") || `<tr><td colspan="6" class="muted">No projects yet. Press + New project.</td></tr>`}
  </tbody></table></div>`;

  const costsHtml = costsView(g, ps);

  mount(`
  <div class="crumbs"><a href="#/">Home</a> / <span class="row" style="display:inline-flex;gap:6px"><span class="dot" style="width:8px;height:8px;background:${sp?.color || "#B5AFA3"}"></span><a href="#/space/${sp?.id || ""}">${esc(sp?.name || "No space")}</a></span> / ${esc(g.name)}</div>
  <header class="spread" style="align-items:flex-start">
    <div style="max-width:680px"><div class="tiny muted" style="font-weight:700;letter-spacing:.08em;text-transform:uppercase">Program</div><h1 class="row" style="gap:12px;margin-top:2px">${esc(g.name)} ${statusPill(g.status)}</h1>
    ${g.description ? `<p style="margin:8px 0 0;line-height:1.5;color:var(--ink2)">${esc(g.description)}</p>` : ""}
    ${g.goal ? `<p class="small" style="margin:6px 0 0"><b>Goal:</b> ${esc(g.goal)}</p>` : ""}</div>
    <div class="row">
      <div class="seg" role="tablist" aria-label="View"><button role="tab" aria-selected="${view === "board"}" class="${view === "board" ? "on" : ""}" data-view="board">Combined board</button><button role="tab" aria-selected="${view === "projects"}" class="${view === "projects" ? "on" : ""}" data-view="projects">Projects</button><button role="tab" aria-selected="${view === "costs"}" class="${view === "costs" ? "on" : ""}" data-view="costs">Costs</button></div>
      <button class="btn" id="editG">Edit program</button>
      <a class="btn primary" href="#/new?space=${g.space_id || ""}&program=${g.id}">+ New project</a>
    </div>
  </header>
  <section class="stats">
    <div class="card stat"><div class="l">Projects</div><div class="v">${ps.length}</div><div class="s">${ps.filter(p => p.method === "cpm").length} on critical path · ${ps.filter(p => p.method === "board").length} on a board</div></div>
    <div class="card stat"><div class="l">Doing now</div><div class="v">${st.doing}</div><div class="s">across ${new Set(st.ts.filter(t => t.status === "doing").map(t => t.project_id)).size} projects</div></div>
    <div class="card stat"><div class="l">To do</div><div class="v">${st.ts.filter(t => t.status === "todo").length}</div><div class="s">ideas and planned work</div></div>
    <div class="card stat"><div class="l">Progress</div><div class="v">${st.pct}%</div><div class="s">${st.done} of ${st.total} tasks done</div></div>
  </section>
  <div class="pgrid">
    <div class="mainc">${view === "projects" ? rollHtml : view === "costs" ? costsHtml : boardHtml}</div>
    <aside class="aside">
      <div class="card"><h3 style="font-family:var(--head);font-size:16px;margin-bottom:6px">Priorities</h3>
        <p class="small muted" style="margin:0 0 6px">Ranked across every project. Tag a task "Feature 1" or "New app 2" to put it here.</p>
        ${pri.map(t => { const p = project(t.project_id); return `<div class="mrow" style="align-items:flex-start"><button class="glabel" style="height:auto;padding:0;text-align:left" data-task="${t.id}"><span style="font-weight:500">${esc(t.title)}</span><span class="small" style="color:${projectHue(p)}">${esc(p.name)} · ${t.status === "doing" ? "Doing" : "To do"}</span></button><span class="small muted" style="white-space:nowrap">${esc(priorityOf(t).label)}</span></div>`; }).join("") || `<div class="small muted">No ranked tasks yet.</div>`}
      </div>
      <div class="card"><h3 style="font-family:var(--head);font-size:16px;margin-bottom:6px">Projects</h3>
        ${ps.map(p => { const s = projectStats(p); return `<div class="mrow"><a href="#/p/${p.id}" class="row" style="gap:7px;color:var(--ink)"><span class="dot" style="width:8px;height:8px;background:${projectHue(p)}"></span>${esc(p.name)}</a><span class="small muted">${s.pct}%</span></div>`; }).join("") || `<div class="small muted">None yet.</div>`}
      </div>
    </aside>
  </div>`, "prog:" + g.id, main => {
    $$("[data-view]", main).forEach(b => b.onclick = () => go(link({ view: b.dataset.view })));
    $("#editG", main).onclick = () => programDialog(g);
    const ncc = $("#newCC", main); if (ncc) ncc.onclick = () => costCenterDialog(g);
    $$("[data-editcc]", main).forEach(b => b.onclick = () => costCenterDialog(g, S.costCenters.find(c => c.id === b.dataset.editcc)));
    $$("form[data-ccexp]", main).forEach(f => f.onsubmit = async e => { e.preventDefault();
      S.expenses.push(await save("wb_expenses", { cost_center_id: f.dataset.ccexp, project_id: null, kind: "expense", amount: Number(f.amt.value), note: f.note.value.trim() || null, who: S.me }));
      toast("Expense added"); route(); });
    $$("[data-delccx]", main).forEach(b => b.onclick = async () => { await remove("wb_expenses", b.dataset.delccx); S.expenses = S.expenses.filter(x => x.id !== b.dataset.delccx); route(); });
    $$("[data-task]", main).forEach(el => {
      el.onclick = () => { const t = S.tasks.find(x => x.id === el.dataset.task); taskDialog(project(t.project_id), t); };
      el.onkeydown = e => { if (e.key === "Enter") el.click(); };
    });
    $$("[data-add]", main).forEach(b => b.onclick = () => {
      const p = only ? project(only) : null;
      if (p) return taskDialog(p, null, { status: b.dataset.add });
      pickProject(g, ps, p2 => taskDialog(p2, null, { status: b.dataset.add }));
    });
    $$(".kcard", main).forEach(c => c.ondragstart = e => e.dataTransfer.setData("text/plain", c.dataset.task));
    $$(".col", main).forEach(col => {
      col.ondragover = e => { e.preventDefault(); col.classList.add("over"); };
      col.ondragleave = () => col.classList.remove("over");
      col.ondrop = async e => {
        e.preventDefault(); col.classList.remove("over");
        const t = S.tasks.find(x => x.id === e.dataTransfer.getData("text/plain")); if (!t || t.status === col.dataset.col) return;
        Object.assign(t, await save("wb_tasks", { id: t.id, status: col.dataset.col, done_at: col.dataset.col === "done" ? new Date().toISOString() : null }));
        route();
      };
    });
  });
}

function pickProject(g, ps, then) {
  if (!ps.length) { toast("Add a project to this program first"); return; }
  openDialog(`<form id="pp"><div class="dh"><h2>Add to which project?</h2><button type="button" class="x" data-close aria-label="Close">×</button></div>
    <div class="db"><label class="f">Project<select class="i" name="p">${ps.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></label></div>
    <div class="df"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Next</button></div></form>`, d => {
    $("#pp", d).onsubmit = e => { e.preventDefault(); const p = project(e.target.p.value); closeDialog(); setTimeout(() => then(p), 0); };
  });
}

// Create or edit a program.
export function programDialog(g = {}) {
  const isNew = !g.id;
  openDialog(`<form id="gf"><div class="dh"><h2>${isNew ? "New program" : "Edit program"}</h2><button type="button" class="x" data-close aria-label="Close">×</button></div>
    <div class="db">
      <p class="small muted" style="margin:0">A program groups related projects, like every app in development, and shows them on one combined board.</p>
      <label class="f">Name<input class="i" name="name" required value="${esc(g.name || "")}" placeholder="e.g. Crowder Apps"></label>
      <label class="f">Space<select class="i" name="space">${S.spaces.map(s => `<option value="${s.id}" ${s.id === g.space_id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
      <label class="f">Description <span class="muted" style="font-weight:400">(optional)</span><textarea class="i" name="desc" rows="2">${esc(g.description || "")}</textarea></label>
      <label class="f">Goal <span class="muted" style="font-weight:400">(optional)</span><input class="i" name="goal" value="${esc(g.goal || "")}" placeholder="What the program is for"></label>
      ${isNew ? "" : `<label class="f">Status<select class="i" name="status">${[["planning", "Planning"], ["active", "Active"], ["waiting", "Waiting"], ["done", "Done"], ["archived", "Archived"]].map(([k, n]) => `<option value="${k}" ${g.status === k ? "selected" : ""}>${n}</option>`).join("")}</select></label>`}
    </div>
    <div class="df">${isNew ? "<span></span>" : `<button type="button" class="btn danger" id="gdel">Delete program</button>`}<div class="row"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">${isNew ? "Create" : "Save"}</button></div></div></form>`, d => {
    $("#gf", d).onsubmit = async e => {
      e.preventDefault(); const f = e.target.elements;
      const row = { ...(isNew ? { sort: (S.programs || []).length } : { id: g.id, status: f.status.value }), name: f.name.value.trim(), space_id: f.space.value || null, description: f.desc.value.trim() || null, goal: f.goal.value.trim() || null };
      const saved = await save("wb_programs", row);
      if (isNew) S.programs.push(saved); else Object.assign(g, saved);
      // Projects follow their program into its space.
      for (const p of S.projects.filter(p => p.program_id === saved.id && p.space_id !== saved.space_id)) Object.assign(p, await save("wb_projects", { id: p.id, space_id: saved.space_id }));
      closeDialog(); toast(isNew ? "Program created" : "Saved"); go("#/prog/" + saved.id);
    };
    const del = $("#gdel", d); if (del) del.onclick = async () => {
      if (!confirm(`Delete the program "${g.name}"? Its projects and tasks stay, in the same space, just no longer grouped. Its shared cost centers are deleted, and order lines charged to them go back to "Needs a project".`)) return;
      await remove("wb_programs", g.id);
      S.programs = S.programs.filter(x => x.id !== g.id); S.projects.forEach(p => { if (p.program_id === g.id) p.program_id = null; });
      const gone = S.costCenters.filter(c => c.program_id === g.id).map(c => c.id);
      S.costCenters = S.costCenters.filter(c => !gone.includes(c.id)); S.expenses = S.expenses.filter(x => !gone.includes(x.cost_center_id));
      S.items.forEach(i => { if (gone.includes(i.cost_center_id)) i.cost_center_id = null; });
      closeDialog(); go("#/space/" + (g.space_id || ""));
    };
  });
}

// ---------- shared cost centers ----------
// Spending used by several projects (a developer account, a tool, a subscription) is charged to a
// cost center on the program instead of to one project. "Split evenly" adds an equal share to each
// active project's spending and budget; otherwise it stays at the program level.
function costsView(g, ps) {
  const ccs = programCostCenters(g.id);
  const rows = ps.map(p => ({ p, s: projectStats(p) }));
  const direct = rows.reduce((t, r) => t + r.s.direct, 0);
  const shared = ccs.reduce((t, c) => t + costCenterStats(c).spent, 0);
  const kept = ccs.filter(c => c.split !== "even").reduce((t, c) => t + costCenterStats(c).spent, 0);
  const ccCard = c => {
    const cs = costCenterStats(c);
    const lines = [...cs.items.map(i => { const o = S.orders.find(x => x.id === i.order_id); return { at: o?.ordered_at || i.created_at, html: `<div class="mrow"><span>${esc(i.name)}<br><span class="tiny muted">${esc(o?.store || "")}${o?.ordered_at ? " · " + fmtDay(o.ordered_at.slice(0, 10)) : ""}</span></span><span>${money2((Number(i.price) || 0) * (Number(i.qty) || 1))}</span></div>` }; }),
      ...cs.ex.map(e => ({ at: e.spent_on || e.created_at, html: `<div class="mrow"><span>${esc(e.note || "Expense")}<br><span class="tiny muted">${fmtDay(e.spent_on)}${e.who ? " · " + esc(e.who) : ""}</span></span><span class="row">${money2(e.amount)}<button class="btn ghost sm" data-delccx="${e.id}" aria-label="Remove">×</button></span></div>` }))]
      .sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
    return `<div class="card">
      <div class="spread" style="align-items:flex-start"><div><h3 style="font-family:var(--head);font-size:17px">${esc(c.name)}</h3>
        <div class="small muted" style="margin-top:2px">${c.split === "even" ? `Split evenly · ${money2(cs.each)} to each of ${cs.projects.length} project${cs.projects.length === 1 ? "" : "s"}` : "Kept at the program level"}</div></div>
        <div class="row"><b>${money2(cs.spent)}</b><button class="btn ghost sm" data-editcc="${c.id}">Edit</button></div></div>
      ${c.description ? `<p class="small" style="margin:8px 0 0;color:var(--ink2)">${esc(c.description)}</p>` : ""}
      ${c.budget ? `<div class="bar" style="margin-top:10px"><i style="width:${Math.min(100, cs.spent / c.budget * 100)}%;background:${cs.spent > c.budget ? "var(--bad)" : "var(--ink2)"}"></i></div><div class="spread small muted" style="margin-top:6px"><span>${money(cs.spent)} spent</span><span>${money(c.budget)} budget · ${money(c.budget - cs.spent)} left</span></div>` : ""}
      <div style="margin-top:8px">${lines.slice(0, 10).map(x => x.html).join("") || `<div class="small muted">Nothing charged here yet. Pick "${esc(g.name)} · ${esc(c.name)}" on an order line, or add an expense below.</div>`}
      ${lines.length > 10 ? `<div class="tiny muted" style="padding-top:6px">and ${lines.length - 10} more</div>` : ""}</div>
      <form class="row" data-ccexp="${c.id}" style="margin-top:10px"><input class="i" style="width:110px" name="amt" type="number" step="0.01" placeholder="$" aria-label="Amount" required><input class="i grow" name="note" placeholder="What for" aria-label="What for"><button class="btn sm">Add expense</button></form>
    </div>`;
  };
  return `<div class="stack" style="gap:18px">
    <div class="spread"><div><h2 style="margin:0">Shared cost centers</h2><p class="small muted" style="margin:4px 0 0;max-width:620px">For spending that serves several projects, like a developer account, a tool or a subscription. Charge order lines and expenses here instead of to one project.</p></div>
      <button class="btn primary" id="newCC">+ New cost center</button></div>
    ${ccs.map(ccCard).join("") || `<div class="empty">No cost centers yet. Make one for anything this program's projects share.</div>`}
    <div class="card scroll-x"><h3 style="font-family:var(--head);font-size:16px;margin-bottom:8px">Spending by project</h3>
      <table class="t" style="min-width:560px"><thead><tr><th>Project</th><th style="text-align:right">Direct</th><th style="text-align:right">Shared (split)</th><th style="text-align:right">Total</th><th style="text-align:right">Budget</th></tr></thead><tbody>
      ${rows.map(({ p, s }) => `<tr><td><a href="#/p/${p.id}" style="color:var(--ink);font-weight:600"><span class="dot" style="display:inline-block;width:9px;height:9px;margin-right:7px;background:${projectHue(p)}"></span>${esc(p.name)}</a></td>
        <td style="text-align:right">${money2(s.direct)}</td><td style="text-align:right">${s.shared ? money2(s.shared) : '<span class="muted">—</span>'}</td><td style="text-align:right"><b>${money2(s.spent)}</b></td>
        <td style="text-align:right">${p.budget ? `<span style="color:${s.spent > p.budget ? "var(--bad)" : "inherit"}">${money(p.budget)}</span>` : '<span class="muted">—</span>'}</td></tr>`).join("") || `<tr><td colspan="5" class="muted">No projects yet.</td></tr>`}
      ${kept ? `<tr><td class="muted">Kept at the program level</td><td></td><td></td><td style="text-align:right"><b>${money2(kept)}</b></td><td></td></tr>` : ""}
      <tr><td><b>Program total</b></td><td style="text-align:right">${money2(direct)}</td><td style="text-align:right">${money2(shared - kept)}</td><td style="text-align:right"><b>${money2(direct + shared)}</b></td><td></td></tr>
      </tbody></table></div>
  </div>`;
}

export function costCenterDialog(g, c = {}) {
  const isNew = !c.id;
  const n = programProjects(g.id).length;
  openDialog(`<form id="ccf"><div class="dh"><h2>${isNew ? "New cost center" : "Edit cost center"}</h2><button type="button" class="x" data-close aria-label="Close">×</button></div>
    <div class="db">
      <p class="small muted" style="margin:0">A shared cost for <b>${esc(g.name)}</b>, used across its projects.</p>
      <label class="f">Name<input class="i" name="name" required value="${esc(c.name || "")}" placeholder="e.g. Apple Developer Program, Shared tools"></label>
      <label class="f">Description <span class="muted" style="font-weight:400">(optional)</span><textarea class="i" name="desc" rows="2">${esc(c.description || "")}</textarea></label>
      <label class="f" style="width:180px">Budget <span class="muted" style="font-weight:400">(optional)</span><input class="i" name="budget" type="number" step="0.01" value="${c.budget ?? ""}" placeholder="$"></label>
      <fieldset class="stack" style="gap:8px;border:0;padding:0;margin:0"><legend class="small" style="font-weight:600;margin-bottom:6px">How it counts toward projects</legend>
        <label class="row small" style="font-weight:400;align-items:flex-start;gap:8px"><input type="radio" name="split" value="none" ${c.split !== "even" ? "checked" : ""}><span><b>Keep it at the program level.</b> It shows in the program's costs, not in any project's budget.</span></label>
        <label class="row small" style="font-weight:400;align-items:flex-start;gap:8px"><input type="radio" name="split" value="even" ${c.split === "even" ? "checked" : ""}><span><b>Split evenly across projects.</b> Each of the ${n} active project${n === 1 ? "" : "s"} gets an equal share in its spending and budget.</span></label>
      </fieldset>
    </div>
    <div class="df">${isNew ? "<span></span>" : `<button type="button" class="btn danger" id="ccdel">Delete</button>`}<div class="row"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">${isNew ? "Create" : "Save"}</button></div></div></form>`, d => {
    $("#ccf", d).onsubmit = async e => {
      e.preventDefault(); const f = e.target.elements;
      const row = { ...(isNew ? { program_id: g.id, sort: programCostCenters(g.id).length } : { id: c.id }), name: f.name.value.trim(), description: f.desc.value.trim() || null, budget: f.budget.value === "" ? null : Number(f.budget.value), split: f.split.value };
      const saved = await save("wb_cost_centers", row);
      if (isNew) S.costCenters.push(saved); else Object.assign(c, saved);
      closeDialog(); toast(isNew ? "Cost center created" : "Saved"); go(`#/prog/${g.id}?view=costs`);
    };
    const del = $("#ccdel", d); if (del) del.onclick = async () => {
      const cs = costCenterStats(c);
      if (!confirm(`Delete "${c.name}"? ${cs.items.length ? `Its ${cs.items.length} order line${cs.items.length === 1 ? "" : "s"} go back to "Needs a project". ` : ""}${cs.ex.length ? `Its ${cs.ex.length} expense${cs.ex.length === 1 ? "" : "s"} are deleted.` : ""}`)) return;
      await remove("wb_cost_centers", c.id);
      S.costCenters = S.costCenters.filter(x => x.id !== c.id);
      S.items.forEach(i => { if (i.cost_center_id === c.id) i.cost_center_id = null; });
      S.expenses = S.expenses.filter(x => x.cost_center_id !== c.id);
      closeDialog(); route();
    };
  });
}
