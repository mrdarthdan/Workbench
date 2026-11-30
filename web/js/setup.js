import { S, $, $$, esc, mount, project, save, remove, toast, go, MODULES, METHODS } from "./app.js";

const TEMPLATES = [
  { id: "house", name: "House repair", space: "House", method: "board", mods: ["budget", "parts", "shopping", "contacts", "warranty", "notes"] },
  { id: "app", name: "App release", space: "Side business", method: "cpm", mods: ["hours", "deps", "milestones", "releases", "bugs"] },
  { id: "make", name: "Build something", space: "Hobbies", method: "gantt", mods: ["parts", "shopping", "budget", "hours", "printq", "milestones", "deps"] },
  { id: "shoot", name: "Photo shoot", space: "Hobbies", method: "list", mods: ["gear", "mileage", "notes"] },
  { id: "client", name: "Client job", space: "Side business", method: "board", mods: ["hours", "income", "budget", "contacts", "mileage"] },
  { id: "car", name: "Car maintenance", space: "House", method: "list", mods: ["recurring", "parts", "budget", "warranty"] }
];

export function renderSetup(id, spaceId, programId) {
  const p = id ? project(id) : null;
  const st = {
    name: p?.name || "", description: p?.description || "", program_id: p ? p.program_id || "" : programId || "",
    space_id: p?.space_id || (S.programs || []).find(g => g.id === programId)?.space_id || spaceId || S.spaces[0]?.id,
    method: p?.method || "board", mods: new Set(p?.modules || ["budget", "parts"]), tpl: null,
    budget: p?.budget ?? "", start_date: p?.start_date || "", target_date: p?.target_date || "", status: p?.status || "active"
  };
  const draw = () => {
    const forced = st.method === "cpm" ? { deps: "Needed for Critical path" } : {};
    const on = MODULES.filter(m => st.mods.has(m.id) || forced[m.id]);
    const meth = METHODS.find(m => m.id === st.method);
    mount(`
    <div class="crumbs"><a href="#/">Home</a> / ${p ? `<a href="#/p/${p.id}">${esc(p.name)}</a> / Setup` : "New project"}</div>
    <div class="pgrid">
      <form class="mainc stack" id="sf" style="gap:26px">
        <h1>${p ? "Project setup" : "Set up a project"}</h1>
        <div class="row" style="align-items:flex-end">
          <label class="f grow" style="min-width:260px">Project name<input class="i" name="pname" required value="${esc(st.name)}" placeholder="e.g. Backyard shade sail"></label>
          <div class="f"><span>Space</span><div class="row" style="gap:8px">${S.spaces.map(s => `<button type="button" class="btn ${st.space_id === s.id ? "" : "ghost"}" style="${st.space_id === s.id ? "border:2px solid var(--ink)" : "border:1px solid #DDD8CE"}" aria-pressed="${st.space_id === s.id}" data-space="${s.id}"><span class="dot" style="background:${s.color}"></span>${esc(s.name)}</button>`).join("")}</div></div>
        </div>
        ${(() => { const gs = (S.programs || []).filter(g => g.space_id === st.space_id && g.status !== "archived"); return gs.length || st.program_id ? `<label class="f" style="max-width:420px">Program <span class="muted" style="font-weight:400">(groups it with related projects)</span><select class="i" name="prog"><option value="">None</option>${gs.map(g => `<option value="${g.id}" ${st.program_id === g.id ? "selected" : ""}>${esc(g.name)}</option>`).join("")}</select></label>` : ""; })()}
        <label class="f">Description <span class="muted" style="font-weight:400">(optional)</span><textarea class="i" name="desc" rows="2">${esc(st.description)}</textarea></label>
        ${p ? "" : `<section class="stack"><h2>Start from a template <span class="small muted" style="font-family:var(--font);font-weight:400">sets the method and modules; change anything after</span></h2>
          <div class="row" style="gap:8px">${TEMPLATES.map(t => `<button type="button" class="btn sm" style="${st.tpl === t.id ? "background:var(--ink);color:#fff;border-color:var(--ink)" : ""}" data-tpl="${t.id}">${t.name}</button>`).join("")}</div></section>`}
        <section class="stack"><h2>How do you want to track it?</h2>
          <div class="methods">${METHODS.map(m => `<button type="button" class="mcard ${st.method === m.id ? "on" : ""}" style="${st.method === m.id ? "border-color:" + m.accent : ""}" aria-pressed="${st.method === m.id}" data-method="${m.id}">
            <span style="font-size:20px;font-family:var(--head);font-weight:700;color:${m.accent}">${m.glyph}</span><span style="font-weight:600">${m.name}</span>
            <span class="small" style="line-height:1.4;color:var(--ink2)">${m.desc}</span><span class="small muted" style="margin-top:auto">Good for: ${m.good}</span></button>`).join("")}</div>
          <p class="small muted" style="margin:0">Every project can switch views any time; this is just the one it opens in.</p></section>
        <section class="stack"><div class="spread"><h2>Modules</h2><span class="small muted">${on.length} on</span></div>
          ${[...new Set(MODULES.map(m => m.g))].map(g => `<div class="stack" style="gap:8px"><div class="tiny muted" style="font-weight:700;letter-spacing:.08em;text-transform:uppercase">${g}</div>
          <div class="mods">${MODULES.filter(m => m.g === g).map(m => { const isOn = st.mods.has(m.id) || forced[m.id];
            return `<button type="button" class="mod ${isOn ? "on" : ""}" aria-pressed="${!!isOn}" data-mod="${m.id}"><span class="box">${isOn ? "✓" : ""}</span><span class="stack" style="gap:2px"><span style="font-weight:600;font-size:14px">${m.name}</span><span class="small" style="color:var(--ink2);line-height:1.4">${m.desc}</span>${forced[m.id] ? `<span class="tiny" style="color:var(--warn);font-weight:600">${forced[m.id]}</span>` : ""}</span></button>`; }).join("")}</div></div>`).join("")}
        </section>
        <section class="row" style="align-items:flex-end">
          ${st.mods.has("budget") ? `<label class="f" style="width:160px">Budget<input class="i" name="budget" type="number" step="1" value="${st.budget}" placeholder="$"></label>` : ""}
          <label class="f" style="width:180px">Start date<input class="i" name="start" type="date" value="${st.start_date}"></label>
          <label class="f" style="width:180px">Target finish<input class="i" name="tdate" type="date" value="${st.target_date}"></label>
          ${p ? `<label class="f" style="width:170px">Status<select class="i" name="status">${[["planning", "Planning"], ["active", "Active"], ["waiting", "Waiting"], ["done", "Done"], ["archived", "Archived"]].map(([k, n]) => `<option value="${k}" ${st.status === k ? "selected" : ""}>${n}</option>`).join("")}</select></label>` : ""}
        </section>
        <div class="row"><button class="btn primary" style="height:48px;padding:0 22px">${p ? "Save changes" : "Create project"}</button>${p ? `<a class="btn" href="#/p/${p.id}">Cancel</a><button type="button" class="btn danger" id="delP" style="margin-left:auto">Delete project</button>` : ""}</div>
      </form>
      <aside class="aside"><div class="card stack" style="position:sticky;top:20px">
        <div class="small muted">Opens as</div>
        <div style="font-family:var(--head);font-size:22px;font-weight:700;color:${meth.accent}">${meth.name}</div>
        <div class="small muted">With these modules</div>
        <div class="row" style="gap:6px">${on.map(m => `<span class="tag" style="font-size:12px;padding:5px 10px">${m.name}</span>`).join("") || `<span class="small muted">None yet</span>`}</div>
        <hr class="l"><div class="small" style="line-height:1.5;color:var(--ink2)">Orders from Procurement can be assigned to any project. Spending shows up whenever a project has orders or the Budget module.</div>
      </div></aside>
    </div>`, p ? "space:" + p.space_id : "#/new", main => {
      const f = $("#sf", main);
      const keep = () => { if (f.prog) st.program_id = f.prog.value; st.name = f.pname.value; st.description = f.desc.value; if (f.budget) st.budget = f.budget.value; st.start_date = f.start.value; st.target_date = f.tdate.value; if (f.status) st.status = f.status.value; };
      $$("[data-space]", main).forEach(b => b.onclick = () => { keep(); st.space_id = b.dataset.space; if (st.program_id && (S.programs || []).find(g => g.id === st.program_id)?.space_id !== st.space_id) st.program_id = ""; draw(); });
      $$("[data-method]", main).forEach(b => b.onclick = () => { keep(); st.method = b.dataset.method; st.tpl = null; draw(); });
      $$("[data-mod]", main).forEach(b => b.onclick = () => { keep(); const m = b.dataset.mod; if (st.method === "cpm" && m === "deps") return; st.mods.has(m) ? st.mods.delete(m) : st.mods.add(m); st.tpl = null; draw(); });
      $$("[data-tpl]", main).forEach(b => b.onclick = () => { keep(); const t = TEMPLATES.find(x => x.id === b.dataset.tpl); st.tpl = t.id; st.method = t.method; st.mods = new Set(t.mods); const s = S.spaces.find(x => x.name === t.space); if (s) st.space_id = s.id; draw(); });
      f.onsubmit = async e => {
        e.preventDefault(); keep();
        const mods = [...st.mods]; if (st.method === "cpm" && !mods.includes("deps")) mods.push("deps");
        const row = { name: st.name.trim(), description: st.description.trim() || null, space_id: st.space_id, program_id: st.program_id || null, method: st.method, modules: mods,
          budget: st.budget === "" ? null : Number(st.budget), start_date: st.start_date || null, target_date: st.target_date || null, status: st.status };
        if (p) { row.id = p.id; Object.assign(p, await save("wb_projects", row)); toast("Saved"); go("#/p/" + p.id); }
        else { row.sort = S.projects.length; const np = await save("wb_projects", row); S.projects.push(np); toast("Project created"); go("#/p/" + np.id); }
      };
      const del = $("#delP", main); if (del) del.onclick = async () => {
        if (!confirm(`Delete "${p.name}" and all its tasks, hours and notes? Orders stay in Procurement, unassigned. This can't be undone.`)) return;
        await remove("wb_projects", p.id);
        S.projects = S.projects.filter(x => x.id !== p.id); S.tasks = S.tasks.filter(t => t.project_id !== p.id);
        S.items.forEach(i => { if (i.project_id === p.id) i.project_id = null; if (i.suggested_project_id === p.id) i.suggested_project_id = null; });
        toast("Project deleted"); go("#/");
      };
    });
  };
  draw();
}
