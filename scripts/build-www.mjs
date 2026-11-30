// Builds www/ for the iPhone app from web/ (the same files that go on vPages).
// web/ stays identical to the website; anything iPhone-only is swapped in here or lives in native/.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const web = join(root, "web"), www = join(root, "www"), nm = join(root, "node_modules");
rmSync(www, { recursive: true, force: true });
cpSync(web, www, { recursive: true });
cpSync(join(root, "native"), www, { recursive: true });
mkdirSync(join(www, "vendor"), { recursive: true });

const copy = (from, to) => {
  const src = join(nm, from);
  if (!existsSync(src)) throw new Error(`missing ${from}; run npm install`);
  cpSync(src, join(www, "vendor", to), { recursive: true });
};
copy("@supabase/supabase-js/dist/umd/supabase.js", "supabase.js");
copy("@capacitor/core/dist/capacitor.js", "capacitor.js");
copy("@capacitor/share/dist/plugin.js", "share.js");
copy("@capacitor/filesystem/dist/plugin.js", "filesystem.js");

const swap = (file, from, to) => {
  const p = join(www, file);
  const s = readFileSync(p, "utf8");
  if (!s.includes(from)) throw new Error(`${file}: expected to find ${from}`);
  writeFileSync(p, s.split(from).join(to));
};

// No page zoom in the app: iOS zooms in when a text field under 16px gets focus and doesn't zoom back.
swap("index.html", 'content="width=device-width, initial-scale=1, viewport-fit=cover"',
  'content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover"');
swap("index.html", '<link rel="stylesheet" href="styles.css">',
  '<link rel="stylesheet" href="styles.css">\n<link rel="stylesheet" href="native.css">');
swap("index.html", '<script type="module" src="js/app.js"></script>',
  '<script src="vendor/capacitor.js"></script>\n<script src="vendor/filesystem.js"></script>\n<script src="vendor/share.js"></script>\n' +
  '<script src="vendor/supabase.js"></script>\n<script src="native.js"></script>\n<script type="module" src="js/app.js"></script>');

// supabase-js from the app bundle instead of the CDN (the UMD build sets window.supabase).
swap("js/app.js", 'import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";',
  "const { createClient } = window.supabase;");
// Account emails (sign-up confirm, password reset) must link to the website, not capacitor://localhost.
swap("js/app.js", "location.origin + location.pathname", "(window.WB_SITE || location.origin + location.pathname)");
// Labels: hand the PNGs to the native share sheet (JADENS app, AirDrop, Files).
swap("js/labels.js", "    if (navigator.canShare && navigator.canShare({ files })) {",
  "    if (window.wbNativeShare) {\n" +
  "      try { await window.wbNativeShare(files); d.close(); } catch (e) { if (!/cancel/i.test(String(e?.message || e))) toast(\"Sharing failed: \" + (e?.message || e)); }\n" +
  "    } else if (navigator.canShare && navigator.canShare({ files })) {");
console.log("www/ is ready");
