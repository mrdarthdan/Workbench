import { S, $, $$, esc, mount, money, money2, project, space, colorOf, projectTasks, projectStats, costCenterStats, hasMod, save, remove, toast, route, go,
  openDialog, closeDialog, parseDay, ymd, addDays, dayDiff, fmtDay, today, holidayMap, MODULES, METHODS } from "./app.js";
import { statusPill } from "./home.js";

// ---------- schedule (shared by Gantt and Critical path) ----------
export function schedule(p) {
  const ts = projectTasks(p.id);
  const byId = Object.fromEntries(ts.map(t => [t.id, t]));
  const starts = ts.filter(t => t.start_date).map(t => parseDay(t.start_date));
  const start0 = p.start_date ? parseDay(p.start_date) : starts.length ? new Date(Math.min(...starts)) : today();
  const dur = t => t.kind === "milestone" ? 0 : Math.max(1, t.duration_days || 1);
  const info = {}; const visiting = new Set();
  function es(t) {
    if (info[t.id]) return info[t.id].es;
    if (visiting.has(t.id)) return 0; // cycle guard
    visiting.add(t.id);
    let s = t.start_date ? Math.max(0, dayDiff(start0, parseDay(t.start_date))) : 0;
    for (const d of t.depends_on || []) if (byId[d]) s = Math.max(s, es(byId[d]) + dur(byId[d]));
    visiting.delete(t.id);
    info[t.id] = { es: s, ef: s + dur(t), dur: dur(t) };
    return s;
  }
  ts.forEach(es);
  const end = ts.length ? Math.max(...ts.map(t => info[t.id].ef)) : 0;
  const succ = {}; ts.forEach(t => (t.depends_on || []).forEach(d => { if (byId[d]) (succ[d] = succ[d] || []).push(t.id); }));
  const lf = {};
  const order = [...ts].sort((a, b) => info[b.id].ef - info[a.id].ef);
  function lfOf(id) {
    if (lf[id] != null) return lf[id];
    const ss = succ[id] || [];
    lf[id] = ss.length ? Math.min(...ss.map(s => lfOf(s) - info[s].dur)) : end;
    return lf[id];
  }
  order.forEach(t => lfOf(t.id));
  ts.forEach(t => { const i = info[t.id]; i.lf = lf[t.id]; i.ls = i.lf - i.dur; i.slack = Math.max(0, i.ls - i.es); i.crit = i.slack === 0; });
  // level = longest chain of predecessors
  const level = {};
  function lv(t, seen = new Set()) { if (level[t.id] != null) return level[t.id]; if (seen.has(t.id)) return 0; seen.add(t.id); const ds = (t.depends_on || []).filter(d => byId[d]); level[t.id] = ds.length ? Math.max(...ds.map(d => lv(byId[d], seen) + 1)) : 0; return level[t.id]; }
  ts.forEach(t => lv(t));
  return { ts, info, start0, end, level, byId, date: n => addDays(start0, n) };
}

// ---------- page ----------
export function renderProject(id, view) {
  const p = project(id);
  if (!p) { mount(`<div class="empty">That project doesn't exist anymore. <a href="#/">Go home</a></div>`); return; }
  view = view || p.method;
  const sp = space(p.space_id);
  const st = projectStats(p);
  const sch = schedule(p);
  const facts = [
    ["Progress", st.pct + "%", `${st.done} of ${st.total} tasks done`],
    hasMod(p, "budget") ? ["Budget", p.budget ? `${money(st.spent)} / ${money(p.budget)}` : money(st.spent), p.budget ? money(p.budget - st.spent) + " left" : "no budget set"] : null,
    hasMod(p, "income") ? ["Profit", money(st.income - st.spent), money(st.income) + " in"] : null,
    hasMod(p, "hours") ? ["Hours", (st.minutes / 60).toFixed(1) + " h", "logged so far"] : null,
    ["Finish", p.target_date ? fmtDay(p.target_date) : sch.ts.length && ["gantt", "cpm"].includes(view) ? fmtDay(sch.date(Math.max(0, sch.end - 1))) : "—", p.target_date ? "target" : ["gantt", "cpm"].includes(view) ? "from the schedule" : "no target set"]
  ].filter(Boolean);

  mount(`
  <div class="crumbs"><a href="#/">Home</a> / <span class="row" style="display:inline-flex;gap:6px"><span class="dot" style="width:8px;height:8px;background:${colorOf(p)}"></span><a href="#/space/${sp?.id || ""}">${esc(sp?.name || "No space")}</a></span> / ${(() => { const g = (S.programs || []).find(x => x.id === p.program_id); return g ? `<a href="#/prog/${g.id}">${esc(g.name)}</a> / ` : ""; })()}${esc(p.name)}</div>
  <header class="spread" style="align-items:flex-start">
    <div style="max-width:680px"><h1 class="row" style="gap:12px">${esc(p.name)} ${statusPill(p.status)}</h1>
    ${p.description ? `<p style="margin:8px 0 0;line-height:1.5;color:var(--ink2)">${esc(p.description)}</p>` : ""}</div>
    <div class="row">
      <div class="seg" role="tablist" aria-label="View">${METHODS.map(m => `<button role="tab" aria-selected="${view === m.id}" class="${view === m.id ? "on" : ""}" data-view="${m.id}">${m.name}</button>`).join("")}</div>
      <a class="btn" href="#/p/${p.id}/edit">Setup</a>
      <button class="btn primary" id="addTask">+ Add task</button>
    </div>
  </header>
  <section class="stats">${facts.map(([l, v, s]) => `<div class="card stat"><div class="l">${l}</div><div class="v" style="font-size:22px">${v}</div><div class="s">${s}</div></div>`).join("")}</section>
  <div class="pgrid">
    <div class="mainc" id="view">${viewHtml(p, view, sch)}</div>
    <div class="aside">${modulePanels(p)}</div>
  </div>`, p.program_id ? "prog:" + p.program_id : "space:" + (sp?.id || ""), main => {
    $$("[data-view]", main).forEach(b => b.onclick = () => go(`#/p/${p.id}?view=${b.dataset.view}`));
    $("#addTask").onclick = () => taskDialog(p, null, {});
    wireView(p, view, main);
    wireModules(p, main);
  });
}

function viewHtml(p, view, sch) {
  const ts = sch.ts;
  if (!ts.length) return `<div class="empty">No tasks yet. Press <b>+ Add task</b> to start${view === "cpm" ? ". Give each task a duration and say what it depends on, and the critical path appears here." : view === "gantt" ? ". Give tasks a start date or a task they follow, and a duration in days." : "."}</div>`;
  if (view === "board") return boardHtml(p, ts);
  if (view === "list") return listHtml(p, ts);
  if (view === "gantt") return ganttHtml(p, sch);
  if (view === "cpm") return cpmHtml(p, sch);
  return "";
}

// ---------- Board ----------
const COLS = [["todo", "To do"], ["doing", "Doing"], ["done", "Done"]];
function cardHtml(t) {
  const tags = [...(t.tags || [])];
  if (t.due_date) tags.unshift("Due " + fmtDay(t.due_date));
  if (t.kind === "wait") tags.unshift("Waiting");
  if (t.est_hours) tags.push(t.est_hours + " h");
  return `<div class="kcard" draggable="true" data-task="${t.id}" role="button" tabindex="0"><div class="t">${esc(t.title)}</div>${tags.length ? `<div class="tags">${tags.map(x => `<span class="tag">${esc(x)}</span>`).join("")}</div>` : ""}</div>`;
}
function boardHtml(p, ts) {
  return `<div class="board">${COLS.map(([k, n]) => { const list = ts.filter(t => t.status === k);
    return `<div class="col" data-col="${k}"><h3><span>${n}</span><span class="muted">${list.length}</span></h3>${list.map(cardHtml).join("")}
    <button class="addline" data-add="${k}">+ Add</button></div>`; }).join("")}</div>`;
}

// ---------- Checklist ----------
function listHtml(p, ts) {
  const groups = groupByPhase(ts);
  return `<div class="card">${groups.map(([ph, list]) => `
    <div style="margin-bottom:10px"><div class="tiny muted" style="font-weight:700;letter-spacing:.06em;text-transform:uppercase;padding:6px 0">${esc(ph)}</div>
    ${list.map(t => `<div class="trow" style="grid-template-columns:28px minmax(0,1fr) auto">
      <input type="checkbox" ${t.status === "done" ? "checked" : ""} data-check="${t.id}" aria-label="Done: ${esc(t.title)}">
      <button class="glabel" style="height:auto;padding:0" data-task="${t.id}"><span style="${t.status === "done" ? "text-decoration:line-through;color:var(--muted)" : ""}">${esc(t.title)}</span>${t.notes ? `<span class="small muted">${esc(t.notes.slice(0, 90))}</span>` : ""}</button>
      <span class="small muted">${t.due_date ? fmtDay(t.due_date) : ""}</span></div>`).join("")}</div>`).join("")}
    <form class="row" id="quickAdd" style="margin-top:6px"><input class="i grow" name="t" placeholder="Add an item and press Enter" aria-label="New item"><button class="btn">Add</button></form>
  </div>`;
}
function groupByPhase(ts) {
  const order = []; const m = {};
  for (const t of ts) { const k = t.phase || "Tasks"; if (!m[k]) { m[k] = []; order.push(k); } m[k].push(t); }
  return order.map(k => [k, m[k]]);
}

// ---------- Gantt ----------
function ganttHtml(p, sch) {
  const first = addDays(sch.start0, -((sch.start0.getDay() + 6) % 7)); // Monday on/before start
  const lastDay = sch.date(Math.max(sch.end, 1));
  const weeks = Math.max(4, Math.ceil((dayDiff(first, lastDay) + 4) / 7));
  const N = weeks * 7;
  const off = dayDiff(first, sch.start0);
  const pc = d => (d / N * 100).toFixed(3) + "%";
  const hol = holidayMap(first.getFullYear(), addDays(first, N).getFullYear());
  const shade = [];
  for (let d = 0; d < N; d++) { const day = addDays(first, d); const k = ymd(day);
    if (hol[k]) shade.push(`<div class="goff" style="left:${pc(d)};width:${pc(1)}" title="${esc(hol[k])}"></div>`);
    else if (day.getDay() === 0 || day.getDay() === 6) shade.push(`<div class="gwe" style="left:${pc(d)};width:${pc(1)}"></div>`); }
  const td = dayDiff(first, today());
  const rows = [];
  for (const [ph, list] of groupByPhase(sch.ts)) {
    rows.push({ phase: ph });
    for (const t of list.sort((a, b) => sch.info[a.id].es - sch.info[b.id].es)) rows.push({ t });
  }
  const labels = rows.map(r => r.phase ? `<div class="glabel phase">${esc(r.phase)}</div>` :
    `<button class="glabel" data-task="${r.t.id}"><span style="font-size:14px;font-weight:${r.t.kind === "milestone" ? 600 : 500}">${esc(r.t.title)}</span><span class="tiny muted">${depText(r.t, sch)}</span></button>`).join("");
  const bars = rows.map(r => {
    if (r.phase) return `<div class="grw phase"></div>`;
    const t = r.t, i = sch.info[t.id], s = off + i.es;
    if (t.kind === "milestone") return `<div class="grw"><button class="gmile" style="left:${pc(s)}" data-task="${t.id}" aria-label="${esc(t.title)}, ${fmtDay(sch.date(i.es))}"></button></div>`;
    const cls = t.kind === "wait" ? "wait" : t.status === "done" ? "done" : t.status === "doing" ? "doing" : "plan";
    return `<div class="grw"><button class="gbar ${cls}" style="left:${pc(s)};width:${pc(i.dur)}" data-task="${t.id}" title="${esc(t.title)}: ${fmtDay(sch.date(i.es))} – ${fmtDay(sch.date(i.ef - 1))}">${i.dur >= 3 ? esc(t.title) : ""}</button></div>`;
  }).join("");
  return `<div class="gantt"><div class="gwrap">
    <div class="glabels"><div class="ghead" style="padding-left:16px">Task</div>${labels}</div>
    <div class="gbody"><div class="gweeks">${Array.from({ length: weeks }, (_, w) => `<div>${fmtDay(addDays(first, w * 7))}</div>`).join("")}</div>
      <div style="position:relative">${shade.join("")}${td >= 0 && td <= N ? `<div class="gtoday" style="left:${pc(td)}" title="Today"></div>` : ""}${bars}</div></div>
  </div></div>
  <div class="row small muted" style="margin-top:10px;gap:16px">
    <span class="row" style="gap:6px"><span style="width:20px;height:10px;border-radius:3px;background:var(--biz)"></span>Done</span>
    <span class="row" style="gap:6px"><span style="width:20px;height:10px;border-radius:3px;background:#9CCBB1"></span>Planned</span>
    <span class="row" style="gap:6px"><span style="width:20px;height:10px;border-radius:3px;background:repeating-linear-gradient(135deg,#C9C3B6 0 4px,#ECE8E0 4px 8px)"></span>Waiting</span>
    <span class="row" style="gap:6px"><span style="width:10px;height:14px;background:#F3D9C4"></span>Holiday</span>
    <span>Tasks with no start date start when the tasks they follow finish.</span></div>`;
}
function depText(t, sch) {
  const ds = (t.depends_on || []).map(d => sch.byId[d]?.title).filter(Boolean);
  const i = sch.info[t.id];
  return (t.kind === "milestone" ? fmtDay(sch.date(i.es)) : `${i.dur} day${i.dur === 1 ? "" : "s"}`) + (ds.length ? " · after " + ds.join(", ") : "");
}

// ---------- Critical path ----------
function cpmHtml(p, sch) {
  const W = 184, H = 88, GX = 70, GY = 36, PAD = 28;
  const cols = {}; sch.ts.forEach(t => { const l = sch.level[t.id]; (cols[l] = cols[l] || []).push(t); });
  const pos = {};
  Object.entries(cols).forEach(([l, list]) => {
    list.sort((a, b) => (sch.info[b.id].crit - sch.info[a.id].crit) || sch.info[a.id].es - sch.info[b.id].es);
    list.forEach((t, k) => pos[t.id] = { x: PAD + Number(l) * (W + GX), y: PAD + k * (H + GY) });
  });
  const width = PAD * 2 + (Math.max(...Object.keys(cols).map(Number)) + 1) * (W + GX) - GX;
  const height = PAD * 2 + Math.max(...Object.values(cols).map(c => c.length)) * (H + GY) - GY;
  const edges = [];
  sch.ts.forEach(t => (t.depends_on || []).forEach(d => {
    if (!pos[d] || !pos[t.id]) return;
    const a = pos[d], b = pos[t.id];
    const crit = sch.info[t.id].crit && sch.info[d].crit && sch.info[d].ef === sch.info[t.id].es;
    const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x - 2, y2 = b.y + H / 2, mx = x1 + GX / 2;
    edges.push(`<path d="M${x1} ${y1} H${mx} V${y2} H${x2}" fill="none" stroke="${crit ? "#C25A14" : "#A8A193"}" stroke-width="${crit ? 2.5 : 1.5}" ${crit ? "" : 'stroke-dasharray="5 5"'} marker-end="url(#${crit ? "ah1" : "ah2"})"/>`);
  }));
  const crit = sch.ts.filter(t => sch.info[t.id].crit);
  const most = Math.max(0, ...sch.ts.map(t => sch.info[t.id].slack));
  // Color by where each task is: done, doing, behind (doing past its planned finish or due date), or still to come.
  const td = today();
  const late = t => t.status === "doing" && (sch.date(sch.info[t.id].ef - 1) < td || (t.due_date && parseDay(t.due_date) < td));
  const stateOf = t => t.status === "done" ? "done" : late(t) ? "late" : t.status === "doing" ? "doing" : "next";
  const DOT = { done: "#2C7A55", doing: "#C25A14", late: "#B0333A", next: "#6E8FBF" };
  const nLate = sch.ts.filter(late).length;
  return `<div class="stats" style="margin-bottom:16px">
      <div class="card stat"><div class="l">Project length</div><div class="v">${sch.end} day${sch.end === 1 ? "" : "s"}</div><div class="s">${fmtDay(sch.start0)} → ${fmtDay(sch.date(Math.max(0, sch.end - 1)))}</div></div>
      <div class="card stat"><div class="l">On the critical path</div><div class="v" style="color:#A14A10">${crit.length} of ${sch.ts.length}</div><div class="s">a delay here moves the finish</div></div>
      <div class="card stat"><div class="l">Most slack</div><div class="v">${most} day${most === 1 ? "" : "s"}</div><div class="s">room to slip without moving the finish</div></div>
      <div class="card stat"><div class="l">Behind schedule</div><div class="v" style="color:${nLate ? "var(--bad)" : "inherit"}">${nLate}</div><div class="s">${nLate ? "doing, past the planned finish" : "nothing late"}</div></div>
    </div>
    <div class="net" style="height:${Math.min(height + 4, 620)}px"><div style="position:relative;width:${width}px;height:${height}px">
      <svg width="${width}" height="${height}" aria-hidden="true"><defs>
        <marker id="ah1" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#C25A14"/></marker>
        <marker id="ah2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#A8A193"/></marker></defs>${edges.join("")}</svg>
      ${sch.ts.map(t => { const i = sch.info[t.id], q = pos[t.id];
        return `<button class="node ${stateOf(t)} ${i.crit ? "crit" : ""}" style="left:${q.x}px;top:${q.y}px" data-task="${t.id}"><b>${esc(t.title)}</b><span class="small">${t.kind === "milestone" ? "Milestone" : i.dur + " day" + (i.dur === 1 ? "" : "s")} · ${i.crit ? "critical" : i.slack + " days slack"}${{ done: " · done", late: " · behind", doing: " · doing", next: "" }[stateOf(t)]}</span></button>`; }).join("")}
    </div></div>
    <div class="row small muted" style="margin-top:10px;gap:16px">${[["done", "Done"], ["doing", "Doing"], ["late", "Behind schedule"], ["next", "Still to come"]].map(([k, n]) => `<span class="row" style="gap:6px"><span class="node-key ${k}"></span>${n}</span>`).join("")}<span>Thick border = on the critical path</span></div>
    <div class="card scroll-x" style="margin-top:16px"><table class="t"><thead><tr><th>Task</th><th>Days</th><th>Depends on</th><th>Starts</th><th>Finishes</th><th>Slack</th></tr></thead><tbody>
    ${[...sch.ts].sort((a, b) => sch.info[a.id].es - sch.info[b.id].es).map(t => { const i = sch.info[t.id];
      return `<tr><td><button class="glabel" style="height:auto;padding:0;flex-direction:row;gap:8px;align-items:center" data-task="${t.id}"><span class="dot" style="background:${DOT[stateOf(t)]}"></span>${esc(t.title)}</button></td><td>${i.dur}</td>
      <td class="muted">${(t.depends_on || []).map(d => esc(sch.byId[d]?.title || "")).filter(Boolean).join(", ") || "—"}</td>
      <td>${fmtDay(sch.date(i.es))}</td><td>${fmtDay(sch.date(Math.max(i.es, i.ef - 1)))}</td><td style="font-weight:600;color:${i.crit ? "#A14A10" : "var(--good)"}">${i.crit ? "Critical" : i.slack + " days"}</td></tr>`; }).join("")}
    </tbody></table><p class="small muted" style="margin:10px 0 0">Days are calendar days from the project start${p.start_date ? "" : " (set a start date in Setup)"}. Change a duration or a link and everything updates.</p></div>`;
}

// ---------- wiring ----------
function wireView(p, view, main) {
  $$("[data-task]", main).forEach(el => {
    el.onclick = () => taskDialog(p, S.tasks.find(t => t.id === el.dataset.task));
    el.onkeydown = e => { if (e.key === "Enter") el.click(); };
  });
  if (view === "board") {
    $$("[data-add]", main).forEach(b => b.onclick = () => taskDialog(p, null, { status: b.dataset.add }));
    $$(".kcard", main).forEach(c => c.ondragstart = e => { e.dataTransfer.setData("text/plain", c.dataset.task); });
    $$(".col", main).forEach(col => {
      col.ondragover = e => { e.preventDefault(); col.classList.add("over"); };
      col.ondragleave = () => col.classList.remove("over");
      col.ondrop = async e => {
        e.preventDefault(); col.classList.remove("over");
        const t = S.tasks.find(x => x.id === e.dataTransfer.getData("text/plain")); if (!t || t.status === col.dataset.col) return;
        const row = await save("wb_tasks", { id: t.id, status: col.dataset.col, done_at: col.dataset.col === "done" ? new Date().toISOString() : null });
        Object.assign(t, row); route();
      };
    });
  }
  if (view === "list") {
    $$("[data-check]", main).forEach(cb => cb.onchange = async () => { const t = S.tasks.find(x => x.id === cb.dataset.check); Object.assign(t, await save("wb_tasks", { id: t.id, status: cb.checked ? "done" : "todo", done_at: cb.checked ? new Date().toISOString() : null })); route(); });
    const qa = $("#quickAdd", main); if (qa) qa.onsubmit = async e => { e.preventDefault(); const v = qa.t.value.trim(); if (!v) return;
      const last = projectTasks(p.id).slice(-1)[0];
      S.tasks.push(await save("wb_tasks", { project_id: p.id, title: v, phase: last?.phase || null, sort: (last?.sort || 0) + 1 })); route(); setTimeout(() => $("#quickAdd input")?.focus(), 0); };
  }
}

export function taskDialog(p, t, defaults = {}) {
  const isNew = !t;
  t = t || { project_id: p.id, title: "", status: defaults.status || "todo", kind: "task", duration_days: 1, depends_on: [], tags: [], sort: (projectTasks(p.id).slice(-1)[0]?.sort || 0) + 1, phase: projectTasks(p.id).slice(-1)[0]?.phase || "" };
  const others = projectTasks(p.id).filter(x => x.id !== t.id);
  const showDeps = hasMod(p, "deps") || ["cpm", "gantt"].includes(p.method);
  const phases = [...new Set(projectTasks(p.id).map(x => x.phase).filter(Boolean))];
  openDialog(`<form id="tf">
    <div class="dh"><h2>${isNew ? "New task" : "Edit task"}</h2><button type="button" class="x" data-close aria-label="Close">×</button></div>
    <div class="db">
      <label class="f">Task<input class="i" name="title" required value="${esc(t.title)}" placeholder="What needs doing"></label>
      <div class="row" style="align-items:flex-start">
        <label class="f grow">Status<select class="i" name="status">${COLS.map(([k, n]) => `<option value="${k}" ${t.status === k ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        <label class="f grow">Type<select class="i" name="kind"><option value="task">Task</option><option value="wait" ${t.kind === "wait" ? "selected" : ""}>Waiting (shipping, curing…)</option><option value="milestone" ${t.kind === "milestone" ? "selected" : ""}>Milestone</option></select></label>
      </div>
      <div class="row" style="align-items:flex-start">
        <label class="f grow">Phase or section<input class="i" name="phase" list="phases" value="${esc(t.phase || "")}" placeholder="e.g. Build"><datalist id="phases">${phases.map(x => `<option value="${esc(x)}">`).join("")}</datalist></label>
        <label class="f" style="width:130px">Days<input class="i" name="duration_days" type="number" min="0" value="${t.duration_days ?? 1}"></label>
      </div>
      <div class="row" style="align-items:flex-start">
        <label class="f grow">Start date<input class="i" name="start_date" type="date" value="${t.start_date || ""}"></label>
        <label class="f grow">Due date<input class="i" name="due_date" type="date" value="${t.due_date || ""}"></label>
        ${hasMod(p, "hours") ? `<label class="f" style="width:130px">Est. hours<input class="i" name="est_hours" type="number" step="0.25" min="0" value="${t.est_hours ?? ""}"></label>` : ""}
      </div>
      ${showDeps && others.length ? `<div class="f" style="font-size:13px;font-weight:600">Can't start until these finish<div class="checks">${others.map(o => `<label><input type="checkbox" name="dep" value="${o.id}" ${(t.depends_on || []).includes(o.id) ? "checked" : ""}> ${esc(o.title)}</label>`).join("")}</div></div>` : ""}
      <label class="f">Tags <span class="muted" style="font-weight:400">(comma separated)</span><input class="i" name="tags" value="${esc((t.tags || []).join(", "))}"></label>
      <label class="f">Notes<textarea class="i" name="notes">${esc(t.notes || "")}</textarea></label>
    </div>
    <div class="df">${isNew ? "<span></span>" : `<button type="button" class="btn danger" id="del">Delete</button>`}<div class="row"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></div></div>
  </form>`, d => {
    $("#tf", d).onsubmit = async e => {
      e.preventDefault(); const f = e.target;
      const row = { ...(isNew ? {} : { id: t.id }), project_id: p.id, title: f.elements.title.value.trim(), status: f.status.value, kind: f.kind.value, phase: f.phase.value.trim() || null,
        duration_days: Math.max(0, parseInt(f.duration_days.value || "1", 10)), start_date: f.start_date.value || null, due_date: f.due_date.value || null,
        notes: f.notes.value.trim() || null, tags: f.tags.value.split(",").map(x => x.trim()).filter(Boolean),
        depends_on: showDeps ? $$('input[name=dep]:checked', f).map(x => x.value) : (t.depends_on || []) };
      if (f.est_hours) row.est_hours = f.est_hours.value ? Number(f.est_hours.value) : null;
      if (row.status === "done" && t.status !== "done") row.done_at = new Date().toISOString();
      if (isNew) row.sort = t.sort;
      const saved = await save("wb_tasks", row);
      if (isNew) S.tasks.push(saved); else Object.assign(S.tasks.find(x => x.id === t.id), saved);
      closeDialog(); route();
    };
    const del = $("#del", d); if (del) del.onclick = async () => {
      if (!confirm(`Delete "${t.title}"?`)) return;
      await remove("wb_tasks", t.id);
      S.tasks = S.tasks.filter(x => x.id !== t.id);
      for (const x of S.tasks.filter(x => (x.depends_on || []).includes(t.id))) { x.depends_on = x.depends_on.filter(y => y !== t.id); await save("wb_tasks", { id: x.id, depends_on: x.depends_on }); }
      closeDialog(); route();
    };
  });
}

// ---------- modules ----------
function panel(title, body, extra = "") { return `<div class="card"><div class="spread" style="margin-bottom:8px"><h3 style="font-family:var(--head);font-size:16px">${title}</h3>${extra}</div>${body}</div>`; }

function modulePanels(p) {
  const out = [];
  const st = projectStats(p);
  const items = S.items.filter(i => i.project_id === p.id);
  if (hasMod(p, "budget") || items.length || st.shared) {
    const ex = S.expenses.filter(e => e.project_id === p.id && e.kind === "expense");
    out.push(panel("Spending", `
      ${p.budget ? `<div class="bar"><i style="width:${Math.min(100, st.spent / p.budget * 100)}%;background:${st.spent > p.budget ? "var(--bad)" : colorOf(p)}"></i></div><div class="spread small muted" style="margin:6px 0 4px"><span>${money(st.spent)} spent</span><span>${money(p.budget)} budget</span></div>` : ""}
      ${items.map(i => { const o = S.orders.find(o => o.id === i.order_id); return `<div class="mrow"><span>${esc(i.name)}${i.is_category ? '<span class="cat">category</span>' : ""}<br><span class="tiny muted">${esc(o?.store || "")} · ${statusText(o?.status)}</span></span><span>${money2((Number(i.price) || 0) * (Number(i.qty) || 1))}</span></div>`; }).join("")}
      ${ex.map(e => `<div class="mrow"><span>${esc(e.note || "Expense")}<br><span class="tiny muted">${fmtDay(e.spent_on)}</span></span><span class="row">${money2(e.amount)}<button class="btn ghost sm" data-delx="${e.id}" aria-label="Remove">×</button></span></div>`).join("")}
      ${st.shares.map(({ c, amt }) => `<div class="mrow"><span>Share of ${esc(c.name)}<br><span class="tiny muted">shared program cost, split evenly across ${costCenterStats(c).projects.length} projects</span></span><span>${money2(amt)}</span></div>`).join("")}
      ${!items.length && !ex.length && !st.shared ? `<div class="small muted">Orders assigned to this project and receipts you add show up here.</div>` : ""}
      <form class="row" data-exp="expense" style="margin-top:10px"><input class="i" style="width:110px" name="amt" type="number" step="0.01" placeholder="$" aria-label="Amount" required><input class="i grow" name="note" placeholder="What for" aria-label="What for"><button class="btn sm">Add</button></form>`,
      `<span class="small muted">${money(st.spent)}</span>`));
  }
  if (hasMod(p, "income")) {
    const inc = S.expenses.filter(e => e.project_id === p.id && e.kind === "income");
    out.push(panel("Income", `${inc.map(e => `<div class="mrow"><span>${esc(e.note || "Payment")}<br><span class="tiny muted">${fmtDay(e.spent_on)}</span></span><span class="row">${money2(e.amount)}<button class="btn ghost sm" data-delx="${e.id}" aria-label="Remove">×</button></span></div>`).join("") || `<div class="small muted">No income logged yet.</div>`}
      <div class="mrow"><b>Profit</b><b>${money2(st.income - st.spent)}</b></div>
      <form class="row" data-exp="income" style="margin-top:10px"><input class="i" style="width:110px" name="amt" type="number" step="0.01" placeholder="$" aria-label="Amount" required><input class="i grow" name="note" placeholder="From whom / for what" aria-label="Note"><button class="btn sm">Add</button></form>`, `<span class="small muted">${money(st.income)}</span>`));
  }
  if (hasMod(p, "hours")) {
    const hs = S.hours.filter(h => h.project_id === p.id).slice().reverse();
    const wk = addDays(today(), -7);
    const week = hs.filter(h => parseDay(h.worked_on) >= wk).reduce((s, h) => s + h.minutes, 0);
    const est = projectTasks(p.id).reduce((s, t) => s + (Number(t.est_hours) || 0), 0);
    out.push(panel("Hours", `<div class="small muted" style="margin-bottom:6px">${(week / 60).toFixed(1)} h this week${est ? ` · ${est} h estimated in tasks` : ""}</div>
      ${hs.slice(0, 6).map(h => `<div class="mrow"><span>${esc(h.note || S.tasks.find(t => t.id === h.task_id)?.title || "Work")}<br><span class="tiny muted">${fmtDay(h.worked_on)} · ${esc(h.who || "")}</span></span><span class="row">${(h.minutes / 60).toFixed(2).replace(/\.?0+$/, "")} h<button class="btn ghost sm" data-delh="${h.id}" aria-label="Remove">×</button></span></div>`).join("")}
      <form class="stack" id="logH" style="margin-top:10px;gap:8px"><div class="row"><input class="i" style="width:100px" name="h" type="number" step="0.25" min="0.25" placeholder="Hours" aria-label="Hours" required>
      <select class="i grow" name="task" aria-label="Task"><option value="">No specific task</option>${projectTasks(p.id).filter(t => t.status !== "done").map(t => `<option value="${t.id}">${esc(t.title)}</option>`).join("")}</select></div>
      <div class="row"><input class="i grow" name="note" placeholder="Note (optional)" aria-label="Note"><button class="btn sm">Log</button></div></form>`, `<span class="small muted">${(st.minutes / 60).toFixed(1)} h</span>`));
  }
  if (hasMod(p, "parts")) {
    const ps = S.parts.filter(x => x.project_id === p.id);
    const cost = ps.reduce((s, x) => s + (Number(x.unit_cost) || 0) * (Number(x.qty) || 1), 0);
    out.push(panel("Parts & materials", `${ps.map(x => `<div class="mrow"><span>${esc(x.name)}<br><span class="tiny muted">${x.qty} × ${money2(x.unit_cost)}${x.vendor ? " · " + esc(x.vendor) : ""}</span></span>
      <span class="row" style="gap:4px"><button class="pill ${x.status === "received" ? "p-good" : x.status === "ordered" ? "p-info" : "p-warn"}" style="border:0;cursor:pointer" data-cycle="${x.id}" title="Change status">${x.status === "needed" ? "Needed" : x.status === "ordered" ? "Ordered" : "Received"}</button><button class="btn ghost sm" data-delp="${x.id}" aria-label="Remove">×</button></span></div>`).join("") || `<div class="small muted">List what this project needs.</div>`}
      <form class="stack" id="addPart" style="margin-top:10px;gap:8px"><input class="i" name="name" placeholder="Part or material" aria-label="Part" required>
      <div class="row"><input class="i" style="width:70px" name="qty" type="number" step="any" value="1" aria-label="Qty"><input class="i" style="width:100px" name="cost" type="number" step="0.01" placeholder="$ each" aria-label="Cost each"><input class="i grow" name="vendor" placeholder="Store" aria-label="Store"><button class="btn sm">Add</button></div></form>`, `<span class="small muted">${money(cost)}</span>`));
  }
  if (hasMod(p, "shopping")) {
    const need = S.parts.filter(x => x.project_id === p.id && x.status === "needed");
    const byV = {}; need.forEach(x => (byV[x.vendor || "Anywhere"] = byV[x.vendor || "Anywhere"] || []).push(x));
    out.push(panel("Shopping list", Object.entries(byV).map(([v, list]) => `<div class="tiny muted" style="font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin-top:8px">${esc(v)}</div>${list.map(x => `<label class="mrow" style="justify-content:flex-start;gap:10px;cursor:pointer"><input type="checkbox" data-bought="${x.id}" style="width:18px;height:18px"><span class="grow">${esc(x.name)}${x.qty != 1 ? " × " + x.qty : ""}</span><span class="muted">${x.unit_cost ? money2(x.unit_cost * x.qty) : ""}</span></label>`).join("")}`).join("") || `<div class="small muted">${hasMod(p, "parts") ? "Nothing left to buy. Parts marked Needed show up here." : "Turn on Parts & materials to build the list."}</div>`));
  }
  if (hasMod(p, "milestones")) {
    const sch = schedule(p);
    const ms = sch.ts.filter(t => t.kind === "milestone");
    out.push(panel("Milestones", ms.map(t => `<div class="mrow"><span>${t.status === "done" ? "✓ " : ""}${esc(t.title)}</span><span class="muted">${fmtDay(t.due_date || sch.date(sch.info[t.id].es))}</span></div>`).join("") || `<div class="small muted">Add a task with type Milestone.</div>`));
  }
  for (const m of MODULES.filter(m => m.generic && hasMod(p, m.id))) out.push(genericPanel(p, m));
  return out.join("") || `<div class="card small muted">No modules turned on. <a href="#/p/${p.id}/edit">Add some in Setup</a>.</div>`;
}
const statusText = s => ({ ordered: "Ordered", shipped: "Shipped", out_for_delivery: "Out for delivery", delivered: "Delivered", checked_in: "Checked in", return_started: "Return started", returned: "Returned", cancelled: "Cancelled" }[s] || "");

function genericPanel(p, m) {
  const g = m.generic; const es = S.entries.filter(e => e.project_id === p.id && e.module === m.id);
  const f = g.fields;
  const row = e => {
    const meta = [f.includes("date") && e.on_date ? (g.date || "Date") + ": " + fmtDay(e.on_date) : "", f.includes("num") && e.num != null ? (g.num || "Number") + ": " + Number(e.num) : ""].filter(Boolean).join(" · ");
    const due = g.recurring && e.on_date && parseDay(e.on_date) <= today();
    return `<div class="mrow"><span class="row" style="gap:10px;flex-wrap:nowrap;align-items:flex-start">${f.includes("check") ? `<input type="checkbox" data-echeck="${e.id}" ${e.checked ? "checked" : ""} style="width:18px;height:18px;margin-top:2px" aria-label="Packed">` : ""}
      <span><span style="${e.checked ? "text-decoration:line-through;color:var(--muted)" : ""}">${esc(e.title)}</span>${meta ? `<br><span class="tiny ${due ? "" : "muted"}" style="${due ? "color:var(--bad);font-weight:600" : ""}">${meta}${due ? " · due" : ""}</span>` : ""}${e.body ? `<br><span class="tiny muted">${esc(e.body)}</span>` : ""}</span></span>
      <span class="row" style="gap:4px;flex-wrap:nowrap">${f.includes("status") ? `<button class="pill p-plain" style="border:0;cursor:pointer" data-estat="${e.id}" title="Change status">${esc(e.status || g.status[0])}</button>` : ""}${g.recurring ? `<button class="btn sm" data-eredo="${e.id}">Done</button>` : ""}<button class="btn ghost sm" data-edel="${e.id}" aria-label="Remove">×</button></span></div>`;
  };
  const extraShown = f.includes("check") ? `<span class="small muted">${es.filter(e => e.checked).length}/${es.length}</span>` : `<span class="small muted">${es.length}</span>`;
  return panel(esc(m.name), `${es.map(row).join("") || `<div class="small muted">${esc(m.desc)}.</div>`}
    <form class="stack" data-gen="${m.id}" style="margin-top:10px;gap:8px"><input class="i" name="title" placeholder="${esc(g.title || "Title")}" aria-label="${esc(g.title || "Title")}" required>
    ${f.includes("date") || f.includes("num") ? `<div class="row">${f.includes("date") ? `<label class="f grow" style="font-weight:400;font-size:12px">${esc(g.date || "Date")}<input class="i" name="on_date" type="date"></label>` : ""}${f.includes("num") ? `<label class="f grow" style="font-weight:400;font-size:12px">${esc(g.num || "Number")}<input class="i" name="num" type="number" step="any"></label>` : ""}</div>` : ""}
    ${f.includes("body") ? `<input class="i" name="body" placeholder="${esc(g.body || "Notes")}" aria-label="Notes">` : ""}
    <button class="btn sm" style="align-self:flex-start">Add</button></form>`, extraShown);
}

function wireModules(p, main) {
  $$("form[data-exp]", main).forEach(f => f.onsubmit = async e => { e.preventDefault();
    S.expenses.push(await save("wb_expenses", { project_id: p.id, kind: f.dataset.exp, amount: Number(f.amt.value), note: f.note.value.trim() || null, who: S.me })); route(); });
  $$("[data-delx]", main).forEach(b => b.onclick = async () => { await remove("wb_expenses", b.dataset.delx); S.expenses = S.expenses.filter(x => x.id !== b.dataset.delx); route(); });
  const lh = $("#logH", main); if (lh) lh.onsubmit = async e => { e.preventDefault();
    S.hours.push(await save("wb_hours", { project_id: p.id, task_id: lh.task.value || null, minutes: Math.round(Number(lh.h.value) * 60), note: lh.note.value.trim() || null, who: S.me })); toast("Logged " + lh.h.value + " h"); route(); };
  $$("[data-delh]", main).forEach(b => b.onclick = async () => { await remove("wb_hours", b.dataset.delh); S.hours = S.hours.filter(x => x.id !== b.dataset.delh); route(); });
  const ap = $("#addPart", main); if (ap) ap.onsubmit = async e => { e.preventDefault();
    S.parts.push(await save("wb_parts", { project_id: p.id, name: ap.elements.name.value.trim(), qty: Number(ap.qty.value || 1), unit_cost: ap.cost.value ? Number(ap.cost.value) : null, vendor: ap.vendor.value.trim() || null })); route(); };
  $$("[data-cycle]", main).forEach(b => b.onclick = async () => { const x = S.parts.find(q => q.id === b.dataset.cycle); const nx = { needed: "ordered", ordered: "received", received: "needed" }[x.status]; Object.assign(x, await save("wb_parts", { id: x.id, status: nx })); route(); });
  $$("[data-delp]", main).forEach(b => b.onclick = async () => { await remove("wb_parts", b.dataset.delp); S.parts = S.parts.filter(x => x.id !== b.dataset.delp); route(); });
  $$("[data-bought]", main).forEach(cb => cb.onchange = async () => { const x = S.parts.find(q => q.id === cb.dataset.bought); Object.assign(x, await save("wb_parts", { id: x.id, status: "ordered" })); toast("Marked ordered: " + x.name); route(); });
  $$("form[data-gen]", main).forEach(f => f.onsubmit = async e => { e.preventDefault(); const m = MODULES.find(x => x.id === f.dataset.gen);
    const row = { project_id: p.id, module: m.id, title: f.elements.title.value.trim(), body: f.body?.value.trim() || null, on_date: f.on_date?.value || null, num: f.num?.value ? Number(f.num.value) : null, status: m.generic.status ? m.generic.status[0] : null };
    S.entries.push(await save("wb_entries", row)); route(); });
  $$("[data-echeck]", main).forEach(cb => cb.onchange = async () => { const x = S.entries.find(q => q.id === cb.dataset.echeck); Object.assign(x, await save("wb_entries", { id: x.id, checked: cb.checked })); route(); });
  $$("[data-estat]", main).forEach(b => b.onclick = async () => { const x = S.entries.find(q => q.id === b.dataset.estat); const opts = MODULES.find(m => m.id === x.module).generic.status; const nx = opts[(opts.indexOf(x.status || opts[0]) + 1) % opts.length]; Object.assign(x, await save("wb_entries", { id: x.id, status: nx })); route(); });
  $$("[data-eredo]", main).forEach(b => b.onclick = async () => { const x = S.entries.find(q => q.id === b.dataset.eredo); const n = Number(x.num) || 30; const base = today(); Object.assign(x, await save("wb_entries", { id: x.id, on_date: ymd(addDays(base, n)) })); toast("Next due " + fmtDay(addDays(base, n))); route(); });
  $$("[data-edel]", main).forEach(b => b.onclick = async () => { await remove("wb_entries", b.dataset.edel); S.entries = S.entries.filter(x => x.id !== b.dataset.edel); route(); });
}
