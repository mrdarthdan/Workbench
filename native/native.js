// native.js — iPhone-only extras. The build adds this to www/ only; the vPages site never loads it.
//
// 1. Label printing: the web app shares label PNGs with the share sheet (navigator.share).
//    Inside the app that goes through Capacitor's Share plugin instead, which hands real files
//    to the JADENS app (or AirDrop, Files, Photos).
// 2. Account emails (sign up, password reset) link to the vPages site, because a
//    capacitor://localhost link can't open from Mail.
(function () {
  window.WB_SITE = "https://darthdan.vpages.site/benchwright/";
  document.documentElement.classList.add("native");

  // The plugin scripts (dist/plugin.js) put each plugin on a global like window.capacitorShare.
  const find = name => {
    for (const k of Object.keys(window)) if (/^capacitor/i.test(k) && window[k]?.[name]) return window[k][name];
    return window.Capacitor?.Plugins?.[name];
  };
  const P = () => ({ Filesystem: find("Filesystem"), Share: find("Share") });

  const toBase64 = file => new Promise((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1]);
    r.onerror = () => bad(r.error);
    r.readAsDataURL(file);
  });

  // files: File[] (PNG labels). Writes them to the app's cache, then opens the share sheet.
  window.wbNativeShare = async (files, title = "Benchwright labels") => {
    const { Filesystem, Share } = P();
    if (!Filesystem || !Share) throw new Error("Sharing isn't available in this build");
    const uris = [];
    for (const f of files) {
      const res = await Filesystem.writeFile({ path: "labels/" + f.name, data: await toBase64(f), directory: "CACHE", recursive: true });
      uris.push(res.uri);
    }
    await Share.share({ title, files: uris });
  };
})();
