// Workbench store templates. Plain rules, no AI.
// Each template turns one store email into { store, kind, order_number, items, total, eta_text, tracking }.
// kind: ordered | shipped | out_for_delivery | delivered | return_started | refund | cancelled | update
// Returns { ignore: true } for store mail that isn't about an order (ads), or { error } when it can't read it.

export const TEMPLATE_VERSION = "2026-11-29.3";

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "\u201C", rdquo: "\u201D", mdash: "—", ndash: "\u2013", hellip: "\u2026", reg: "®", trade: "™", copy: "©" };

export function htmlToText(html) {
  if (!html) return "";
  let s = String(html);
  if (!/<[a-z!\/][^>]*>/i.test(s)) return tidy(s);
  s = s.replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|head|title)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|table|section|article|header|footer|blockquote)>/gi, "\n")
    .replace(/<(p|div|tr|li|h[1-6]|table)[^>]*>/gi, "\n")
    .replace(/<\/t[dh]>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  s = s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return isFinite(n) ? String.fromCodePoint(n) : " "; }
    return ENT[e.toLowerCase()] ?? m;
  });
  return tidy(s);
}

function tidy(s) {
  return s.replace(/\r/g, "").replace(/[\u00A0\u200B-\u200F\u202A-\u202E\u2066-\u2069\u034F\u2060\uFEFF\u00AD]/g, " ")
    .split("\n").map(l => l.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n");
}

// Pulls the original sender/subject out of a manually forwarded email.
export function unwrapForward({ from, subject, text, to }) {
  const out = { from: from || "", subject: cleanSubject(subject || ""), to: to || "", text: text || "", forwarded: false };
  const m = /(?:-{2,}\s*Forwarded message\s*-{2,}|Begin forwarded message:|-{2,}\s*Original Message\s*-{2,}|={2,}\s*Forwarded message\s*={2,})/i.exec(out.text);
  if (!m) return out;
  const rest = out.text.slice(m.index + m[0].length);
  const lines = rest.split("\n");
  let i = 0;
  for (; i < Math.min(lines.length, 10); i++) {
    const h = /^(From|Subject|To|Date|Sent|Cc)\s*:\s*(.*)$/i.exec(lines[i]);
    if (!h) { if (i > 0 && lines[i].trim() === "") break; if (i > 1) break; continue; }
    const k = h[1].toLowerCase(), v = h[2].trim();
    if (k === "from") out.from = v;
    else if (k === "subject") out.subject = cleanSubject(v);
    else if (k === "to") out.to = v;
  }
  out.text = lines.slice(i).join("\n");
  out.forwarded = true;
  return out;
}

function cleanSubject(s) { return String(s).replace(/^\s*((fwd?|fw)\s*:\s*)+/i, "").trim(); }

export function detectStore(from) {
  const f = String(from || "").toLowerCase();
  if (/amazon\.(com|ca|co\.uk|com\.mx)\b/.test(f) || /@(?:[\w.-]+\.)?amazon\b/.test(f)) return "amazon";
  if (/homedepot\.com\b/.test(f)) return "homedepot";
  return null;
}

// "$17.99", and Amazon's newer "$ 17 99" (cents in raised text, so the dot is missing).
const money = s => { const m = /\$\s?(-?[\d,]+)(?:\.(\d{2})|\s(\d{2}))(?![\d.,])/.exec(s || ""); return m ? Number(m[1].replace(/,/g, "") + "." + (m[2] || m[3])) : null; };
const TOTAL_LINE = /^(grand total|order total|item subtotal|subtotal|total|refund subtotal|total refund|tax|shipping)\b/i;
const PRICE_LINE = /^\$\s?[\d,]+(?:\.|\s)\d{2}$/;
const LABEL = /^(order|orders|arriving|now arriving|delivered|shipped|ship to|shipping|total|grand total|item|items|subtotal|quantity|qty|sold by|view|track|return|returns|buy again|condition|your|hello|hi |thanks|thank you|estimated|tax|payment|paid|order date|placed on|delivery|deliver to|model|sku|store so|internet|item #|unit price|price|each|qty\.|\$|\d+ items?$|see all|manage|questions|need help|reorder)/i;

function looksLikeName(l) {
  if (!l || l.length < 4 || l.length > 220) return false;
  if (PRICE_LINE.test(l) || LABEL.test(l)) return false;
  if (/^[\d\s#:-]+$/.test(l)) return false;
  if (/^https?:/i.test(l) || /@/.test(l)) return false;
  return /[a-z]/i.test(l);
}

function findTotal(lines) {
  let best = null, rank = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const m = /^(grand total|order total|total charged|total refund|total for this order|order total \(incl\.? tax\)|total)\b/i.exec(l);
    if (!m) continue;
    const r = /grand|order total|charged|this order|refund/i.test(m[1]) ? 2 : 1;
    const v = money(l) ?? money(lines[i + 1]);
    if (v != null && r >= rank) { best = v; rank = r; }
  }
  return best;
}

function findEta(text) {
  const m = /\b((?:now )?arriving|expected|estimated delivery|delivery estimate|arrives)\s*:?\s*(today|tomorrow|(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*(?:,?\s+[a-z]{3,9}\.?\s+\d{1,2})?(?:\s*-\s*(?:[a-z]{3,9}\.?\s+)?\d{1,2})?|[a-z]{3,9}\.?\s+\d{1,2}(?:\s*-\s*(?:[a-z]{3,9}\.?\s+)?\d{1,2})?)/i.exec(text);
  if (!m) return null;
  const verb = /expected|estimated|estimate/i.test(m[1]) ? "Expected" : "Arriving";
  return `${verb} ${m[2].replace(/\s+/g, " ")}`.replace(/\b(\w)/, c => c.toUpperCase());
}

function findTracking(text) {
  const m = /tracking (?:id|number|#)\s*:?\s*([A-Z0-9]{8,34})\b/i.exec(text);
  return m ? m[1] : null;
}

// Items: a name line followed within a few lines by "Quantity: N" or "Qty: N", plus the nearest price.
function findItems(lines) {
  const items = [];
  for (let i = 0; i < lines.length; i++) {
    const q = /^(?:quantity|qty)\.?\s*:?\s*(\d+)\b/i.exec(lines[i]) || /\b(?:quantity|qty)\.?\s*:\s*(\d+)\b/i.exec(lines[i]);
    if (!q) continue;
    let name = null;
    for (let j = i - 1; j >= Math.max(0, i - 4); j--) {
      const cand = lines[j].replace(/\s*(?:quantity|qty)\.?\s*:.*$/i, "").trim();
      if (looksLikeName(cand)) { name = cand; break; }
    }
    if (!name) {
      const same = lines[i].replace(/\b(?:quantity|qty)\.?\s*:\s*\d+.*$/i, "").trim();
      if (looksLikeName(same)) name = same;
    }
    if (!name) continue;
    let price = null;
    for (let j = i; j <= Math.min(lines.length - 1, i + 3); j++) { if (TOTAL_LINE.test(lines[j])) break; const v = money(lines[j]); if (v != null) { price = v; break; } }
    if (price == null) for (let j = i - 1; j >= Math.max(0, i - 3); j--) { const v = money(lines[j]); if (v != null && PRICE_LINE.test(lines[j])) { price = v; break; } }
    items.push({ name: clip(name), qty: Number(q[1]) || 1, price });
  }
  if (items.length) return dedupe(items);
  // Older layout: name line, then "Sold by: ..." then a price.
  for (let i = 1; i < lines.length; i++) {
    if (!/^sold by\b/i.test(lines[i])) continue;
    const name = lines[i - 1];
    if (!looksLikeName(name)) continue;
    let price = null;
    for (let j = i; j <= Math.min(lines.length - 1, i + 3); j++) { const v = money(lines[j]); if (v != null) { price = v; break; } }
    items.push({ name: clip(name), qty: 1, price });
  }
  return dedupe(items);
}

function dedupe(items) {
  const seen = new Set();
  return items.filter(it => { const k = it.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}
const clip = s => (s.length > 160 ? s.slice(0, 157).trimEnd() + "\u2026" : s);

function subjectItem(subject) {
  const m = /["\u201C](.+?)["\u201D](?:\s*(?:and|\+)\s*(\d+)\s+more\s+items?)?/i.exec(subject || "");
  if (!m) return null;
  return { name: clip(m[1].replace(/\.{3}$|\u2026$/, "").trim()), more: m[2] ? Number(m[2]) : 0 };
}

function amazonKind(subject, text) {
  const s = subject || "";
  if (/out for delivery/i.test(s)) return "out_for_delivery";
  if (/^\s*delivered\b|was delivered|has been delivered|package delivered/i.test(s)) return "delivered";
  if (/^\s*shipped\b|has shipped|on the way|was shipped/i.test(s)) return "shipped";
  if (/refund/i.test(s)) return "refund";
  if (/return (?:request|label|started|drop)|^\s*return\b|your return/i.test(s)) return "return_started";
  if (/unable to cancel|couldn't cancel|could not cancel/i.test(s)) return "update";
  if (/cancel/i.test(s)) return "cancelled";
  if (/^\s*ordered\b|your amazon(?:\.com)? order of|order confirmation|thanks for your order|we've received your order/i.test(s)) return "ordered";
  if (/delivery (?:estimate )?update|delay in shipping|your package is delayed|running late|arriving (?:early|late)/i.test(s)) return "update";
  return null;
}

// "2 items: 1 Leather Flower Punches, 1 Leathercraft Stitching Tools" / "1 item: Kitchen Gadgets" / "1 Jewelry item"
function amazonSummaryItems(lines, subject) {
  const cands = lines.concat([String(subject || "").replace(/^\s*(ordered|shipped|delivered|out for delivery|delivery (?:estimate )?update)\s*:?\s*/i, "")]);
  for (const l of cands) {
    let m = /^(\d+)\s+items?\s*:\s*(.+)$/i.exec(l);
    if (m) {
      const parts = m[2].split(/\s*,\s*/).filter(Boolean);
      const items = parts.map(p => { const q = /^(\d+)\s+(.+)$/.exec(p); return { name: clip(q ? q[2] : p), qty: q ? Number(q[1]) : 1, price: null, category: true }; });
      if (items.length === 1 && Number(m[1]) > 1 && !/^\d+\s/.test(parts[0])) items[0].qty = Number(m[1]);
      return items;
    }
    m = /^(\d+)\s+(.+?)\s+items?$/i.exec(l);
    if (m) return [{ name: clip(m[2]), qty: Number(m[1]) || 1, price: null, category: true }];
  }
  return [];
}

function amazonEta(lines) {
  const k = lines.findIndex(x => /^(now arriving|arriving|expected|delivered today|delivered (?:mon|tue|wed|thu|fri|sat|sun)|arrives)\b/i.test(x));
  if (k < 0) return null;
  let l = lines[k];
  if (/:\s*$/.test(l) && lines[k + 1]) l = l.replace(/:\s*$/, "") + " " + lines[k + 1];
  return l.replace(/\s*\u2013\s*/g, "\u2013").slice(0, 60);
}

const ORDER_NO = /\b(?:\d{3}|D\d{2})-\d{7}-\d{7}\b/;

// Older emails can hold several orders ("Your purchase has been divided into 2 orders").
// Each section runs from its "Order Confirmation"/"Arriving" header to the next one.
function amazonSections(lines) {
  const at = []; const seen = new Set();
  lines.forEach((l, i) => { const m = ORDER_NO.exec(l); if (m && !seen.has(m[0])) { seen.add(m[0]); at.push(i); } });
  if (at.length < 2) return null;
  const starts = at.map((i, k) => {
    let s = i, floor = k ? at[k - 1] + 1 : 0;
    for (let j = i - 1; j >= Math.max(floor, i - 8); j--) if (/^(order confirmation|arriving|now arriving|ship to)\b/i.test(lines[j])) s = j;
    return k === 0 ? 0 : s;
  });
  const secs = starts.map((s, k) => lines.slice(s, k + 1 < starts.length ? starts[k + 1] : lines.length));
  // Only split when each section has its own items; refund emails list one order number per item.
  return secs.every(sec => findItems(sec).length) && secs.every(sec => sec.some(l => /order total|grand total/i.test(l))) ? secs : null;
}

export function parseAmazon({ subject, text }) {
  const kind = amazonKind(subject, text);
  if (!kind) return { ignore: true };
  const nums = [...new Set(((text + "\n" + (subject || "")).match(/\b(?:\d{3}|D\d{2})-\d{7}-\d{7}\b/g) || []))];
  if (!nums.length) return { error: "No Amazon order number found" };
  const lines0 = text.split("\n");
  const secs = amazonSections(lines0);
  if (secs) {
    const orders = secs.map(sec => parseAmazonSection({ subject, kind, lines: sec, text: sec.join("\n") }));
    return { ...orders[0], orders };
  }
  return parseAmazonSection({ subject, kind, lines: lines0, text, nums });
}

function parseAmazonSection({ subject, kind, lines, text, nums }) {
  nums = nums || [...new Set((text.match(/\b(?:\d{3}|D\d{2})-\d{7}-\d{7}\b/g) || []))];
  let items = findItems(lines);                // real product names (refund, return, older layouts)
  if (!items.length) items = amazonSummaryItems(lines, subject); // category labels (current layout)
  if (!items.length) { const sub = subjectItem(subject); if (sub) items = [{ name: sub.name, qty: 1, price: null }]; }
  const total = kind === "refund" ? null : findTotal(lines);
  const refund = kind === "refund" ? (findTotal(lines) ?? money((/\$\s?[\d,]+\.\d{2}/.exec(text) || [""])[0])) : null;
  // One item and an order total: the total covers that line, so the unit price is total / qty (tax included).
  if (items.length === 1 && items[0].price == null && total != null) items[0].price = Math.round(total / (items[0].qty || 1) * 100) / 100;
  if (kind === "ordered" && !items.length) return { error: "Couldn't find the items in this Amazon order email" };
  return { store: "Amazon", kind, order_number: nums[0], other_orders: nums.slice(1), items, total, refund,
    refund_for_items: kind === "refund" && /refund issued for|advance refund/i.test(subject || ""),
    eta_text: kind === "delivered" ? null : amazonEta(lines), tracking: findTracking(text) };
}

function homedepotKind(subject) {
  const s = subject || "";
  if (/ready for pick ?up|ready to pick ?up/i.test(s)) return "out_for_delivery";
  if (/picked up|has been delivered|was delivered|^\s*delivered/i.test(s)) return "delivered";
  if (/out for delivery/i.test(s)) return "out_for_delivery";
  if (/shipped|on (?:its|the) way|shipment/i.test(s)) return "shipped";
  if (/refund/i.test(s)) return "refund";
  if (/return/i.test(s)) return "return_started";
  if (/cancel/i.test(s)) return "cancelled";
  if (/order confirmation|received your order|thank you for your order|thanks for your order|order (?:#|number)|your order/i.test(s)) return "ordered";
  if (/delivery|delay|update/i.test(s)) return "update";
  return null;
}

export function parseHomeDepot({ subject, text }) {
  const kind = homedepotKind(subject);
  if (!kind) return { ignore: true };
  const m = /order\s*(?:number|#|no\.?)\s*:?\s*\n?\s*#?\s*([A-Z]{0,3}\d[\dA-Z-]{5,})/i.exec(text) || /order\s*(?:number|#|no\.?)\s*:?\s*#?\s*([A-Z]{0,3}\d[\dA-Z-]{5,})/i.exec(subject || "");
  if (!m) return { error: "No Home Depot order number found" };
  const lines = text.split("\n");
  const items = findItems(lines);
  const total = findTotal(lines);
  if (kind === "ordered" && !items.length) return { error: "Couldn't find the items in this Home Depot order email" };
  const eta = /ready for pick ?up/i.test(subject || "") ? "Ready for pickup" : findEta(text);
  return { store: "Home Depot", kind, order_number: m[1].replace(/-+$/, ""), items, total, eta_text: eta, tracking: findTracking(text) };
}

export const TEMPLATES = [
  { id: "amazon", store: "Amazon", reads: "Ordered, shipped, out for delivery, delivered, returns, refunds", parse: parseAmazon },
  { id: "homedepot", store: "Home Depot", reads: "Order, shipped, ready for pickup, delivered", parse: parseHomeDepot }
];

// Main entry: raw email in, parsed result out.
export function parseEmail({ from, to, subject, html, text }) {
  const body = text && text.trim() ? tidy(text) : htmlToText(html);
  const u = unwrapForward({ from, to, subject, text: body });
  const storeId = detectStore(u.from);
  if (!storeId) return { error: "No template for this sender", from: u.from, subject: u.subject, to: u.to, body: u.text };
  const t = TEMPLATES.find(x => x.id === storeId);
  const r = t.parse({ subject: u.subject, text: u.text });
  return { ...r, template: storeId, from: u.from, subject: u.subject, to: u.to, body: u.text, forwarded: u.forwarded };
}

// Keyword rules \u2192 suggested project. rules: [{ id, words: [..], project_id, only_who }]
export function matchRule(itemName, who, rules) {
  const n = ` ${String(itemName).toLowerCase().replace(/[^a-z0-9.]+/g, " ")} `;
  for (const r of rules || []) {
    if (r.only_who && who && r.only_who.toLowerCase() !== String(who).toLowerCase()) continue;
    if (r.only_who && !who) continue;
    for (const w of r.words || []) {
      const k = String(w).toLowerCase().replace(/[^a-z0-9.]+/g, " ").trim();
      if (k && n.includes(` ${k}`)) return r; // word start, so "turnbuckle" also matches "turnbuckles"
    }
  }
  return null;
}
