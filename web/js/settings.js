import { S, $, $$, esc, mount, save, toast, route, sb, loadAll } from "./app.js";

export function renderSettings() {
  const set = S.settings || {};
  const people = set.people || [];
  mount(`
  <div class="crumbs"><a href="#/">Home</a> / Settings</div>
  <h1>Settings</h1>
  <div class="pgrid">
    <div class="mainc stack" style="gap:22px">
      <section class="card">
        <h2>Household</h2>
        <p class="small muted" style="margin:4px 0 10px">People who can sign in. A new person creates their account on the sign-in page with the email listed here.</p>
        ${S.members.map(m => `<div class="mrow"><span><b>${esc(m.name)}</b> · ${esc(m.email)}</span><span class="pill ${m.user_id ? "p-good" : "p-warn"}">${m.user_id ? "Signed in" : "Invited"}</span></div>`).join("")}
        <form class="row" id="addM" style="margin-top:12px"><input class="i" style="width:160px" name="nm" placeholder="Name" required aria-label="Name"><input class="i grow" name="em" type="email" placeholder="Email" required aria-label="Email"><button class="btn">Invite</button></form>
        <p class="tiny muted" style="margin:8px 0 0">Benchwright doesn't send the invite. Tell them to open darthdan.vpages.site/benchwright and choose "First time? Create an account".</p>
      </section>
      <section class="card">
        <h2>Who ordered it</h2>
        <p class="small muted" style="margin:4px 0 10px">Orders are tagged by the address the store emailed, or by whoever forwarded the email.</p>
        <form id="ppl" class="stack" style="gap:10px">
          ${people.map((p, k) => `<label class="f">${esc(p.name)}'s email addresses <span class="muted" style="font-weight:400">(comma separated)</span><input class="i" name="p${k}" value="${esc((p.emails || []).join(", "))}"></label>`).join("")}
          <button class="btn" style="align-self:flex-start">Save</button></form>
      </section>
      <section class="card">
        <h2>Return window</h2>
        <form class="row" id="ret" style="margin-top:10px"><label class="row small">Assume returns close <input class="i" style="width:80px" name="d" type="number" min="1" value="${set.return_days || 30}"> days after delivery</label><button class="btn sm">Save</button></form>
      </section>
      <section class="card">
        <h2>Spaces</h2>
        <form id="sps" class="stack" style="gap:10px;margin-top:10px">
          ${S.spaces.map(s => `<div class="row"><input type="color" name="c_${s.id}" value="${s.color}" aria-label="Color" style="width:44px;height:44px;border:0;background:none"><input class="i grow" name="n_${s.id}" value="${esc(s.name)}" aria-label="Space name"></div>`).join("")}
          <div class="row"><input type="color" name="c_new" value="#6B5CA5" aria-label="Color" style="width:44px;height:44px;border:0;background:none"><input class="i grow" name="n_new" placeholder="New space (optional)" aria-label="New space"></div>
          <button class="btn" style="align-self:flex-start">Save spaces</button></form>
      </section>
      <section class="card"><h2>AI helpers</h2><p class="small muted" style="margin:6px 0 0">Off. Everything runs on rules and store templates. Bringing your own AI (local model, API key, ChatGPT plan or your AI app) is the next phase.</p></section>
    </div>
  </div>`, "#/settings", main => {
    $("#addM").onsubmit = async e => { e.preventDefault(); const f = e.target;
      const { error } = await sb.from("wb_members").insert({ email: f.em.value.trim().toLowerCase(), name: f.nm.value.trim() });
      if (error) return toast(error.message);
      const ps = [...people]; if (!ps.some(p => p.name.toLowerCase() === f.nm.value.trim().toLowerCase())) ps.push({ name: f.nm.value.trim(), emails: [f.em.value.trim().toLowerCase()] });
      else ps.forEach(p => { if (p.name.toLowerCase() === f.nm.value.trim().toLowerCase() && !p.emails.includes(f.em.value.trim().toLowerCase())) p.emails.push(f.em.value.trim().toLowerCase()); });
      await save("wb_settings", { id: 1, people: ps }); await loadAll(); toast("Invited " + f.nm.value.trim()); route(); };
    $("#ppl").onsubmit = async e => { e.preventDefault(); const f = e.target;
      const ps = people.map((p, k) => ({ ...p, emails: f["p" + k].value.split(",").map(x => x.trim().toLowerCase()).filter(Boolean) }));
      Object.assign(S.settings, await save("wb_settings", { id: 1, people: ps })); toast("Saved"); };
    $("#ret").onsubmit = async e => { e.preventDefault(); Object.assign(S.settings, await save("wb_settings", { id: 1, return_days: Number(e.target.d.value) })); toast("Saved"); };
    $("#sps").onsubmit = async e => { e.preventDefault(); const f = e.target;
      for (const s of S.spaces) Object.assign(s, await save("wb_spaces", { id: s.id, name: f["n_" + s.id].value.trim() || s.name, color: f["c_" + s.id].value }));
      if (f.n_new.value.trim()) S.spaces.push(await save("wb_spaces", { name: f.n_new.value.trim(), color: f.c_new.value, sort: S.spaces.length + 1 }));
      toast("Spaces saved"); route(); };
  });
}
