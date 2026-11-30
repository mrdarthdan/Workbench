// Workbench store templates. Plain rules, no AI.
// Each template turns one store email into { store, kind, order_number, items, total, eta_text, tracking }.
// kind: ordered | shipped | out_for_delivery | delivered | return_started | refund | cancelled | update
// Returns { ignore: true } for store mail that isn't about an order (ads), or { error } when it can't read it.

export const TEMPLATE_VERSION = "2026-11-30.4";

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", mdash: "—", ndash: "–", hellip: "…", reg: "®", trade: "™", copy: "©", zwnj: " ", zwj: " ", shy: "", lrm: " ", rlm: " ", ensp: " ", emsp: " ", thinsp: " ", times: "×", bull: "•", middot: "·" };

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
  return s.replace(/\r/g, "").replace(/[ ​-‏‪-‮⁦-⁩͏⁠﻿­]/g, " ")
    .split("\n").flatMap(l => /^\s*\|.*\|\s*$/.test(l) ? l.split("|") : [l])
    .map(l => l.replace(/[ \t]+/g, " ").trim()).filter(l => l && !/^[-:| ]+$/.test(l)).join("\n");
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
const clip = s => (s.length > 160 ? s.slice(0, 157).trimEnd() + "…" : s);

function subjectItem(subject) {
  const m = /["“](.+?)["”](?:\s*(?:and|\+)\s*(\d+)\s+more\s+items?)?/i.exec(subject || "");
  if (!m) return null;
  return { name: clip(m[1].replace(/\.{3}$|…$/, "").trim()), more: m[2] ? Number(m[2]) : 0 };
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
  return l.replace(/\s*–\s*/g, "–").slice(0, 60);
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

// ---------- More stores (added for Gmail) ----------

// "JetKVM Shop" <jetkvm-shop@barepart.com>  ->  "JetKVM Shop"
export function displayName(from) {
  const s = String(from || "").trim();
  const m = /^\s*"?([^"<]+?)"?\s*<[^>]+>/.exec(s);
  return m ? m[1].trim() : "";
}
const domainOf = from => ((/@([a-z0-9.-]+)/i.exec(String(from || "")) || [])[1] || "").toLowerCase();
const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;

function storeName(from, subject) {
  const n = storeName0(from, subject);
  return n === n.toUpperCase() && /[A-Z]{5,}/.test(n) ? n.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) : n;
}
function storeName0(from, subject) {
  const sub = String(subject || "");
  const DATE = /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d|^\d/i;
  let m = /\breceipt from (.+?)(?:\s+#|\s+for your|\s*\[|$)/i.exec(sub);
  if (m && !DATE.test(m[1])) return m[1].trim();
  m = /\b[Yy]our (?![Oo]rder\b|[Rr]eceipt\b|[Rr]ecent\b)([A-Z][\w&'.+ -]{1,30}?) (?:[Oo]rder|[Rr]eceipt)\b/.exec(sub);
  if (m) return m[1].trim();
  let n = displayName(from).replace(/^orders?\s*@?\s*/i, "").replace(/\s+(shop|store|support|team|orders?|billing|receipts?)$/i, "").trim();
  if (n && !/@/.test(n)) return n;
  const d = domainOf(from).split(".");
  return cap(d.length > 1 ? d[d.length - 2] : d[0] || "Store");
}

// Never turn these into orders: restaurants and medical bills.
const FOOD = /chick-?fil-?a|doordash|uber ?eats|grubhub|postmates|starbucks|mcdonald|domino'?s|pizza|taco bell|wendy'?s|burger|chipotle|panda express|subway|in-n-out|dutch bros|panera|sonic drive|jack in the box|raising cane|cafe rio|cafe zupas|crumbl|dairy queen|restaurant/i;
const MEDICAL = /number\.tech|care center|clinic|medical|pharmacy|walgreens|\bcvs\b|mychart|hospital|dental|dentist|orthodont|urgent care|pediatric|patient|banner health|honorhealth|labcorp|quest diagnostics/i;
export function isSkipped(from, subject, text) {
  // The sender decides; the subject only counts for payment receipts ("Receipt from CHICK-FIL-A..."),
  // so an Amazon order for a pizza stone or a grill cover still goes through.
  if (FOOD.test(from) || MEDICAL.test(from)) return true;
  if (/receipt from|payment to|your .{0,40}receipt/i.test(subject || "") && (FOOD.test(subject) || MEDICAL.test(subject))) return true;
  if (/patient name|cardholder name:.*\n.*patient/i.test(String(text || "").slice(0, 1500))) return true;
  return false;
}

function orderNumber(subject, text) {
  const pats = [
    /order\s*(?:number|no\.?|#|num)\s*[:#]?\s*#?\s*([A-Z0-9][A-Z0-9.-]{3,})/i,
    /order\s+#\s*([A-Z0-9][A-Z0-9-]{3,})/i,
    /receipt\s*(?:number|no\.?|id)?\s*[:#]\s*#?\s*([A-Z0-9][A-Z0-9-]{3,})/i,
    /\[#([A-Z0-9][A-Z0-9-]{3,})\]/i,
    /(?:invoice|transaction)\s*(?:number|no\.?|id|#)\s*[:#]?\s*#?\s*([A-Z0-9][A-Z0-9.-]{3,})/i
  ];
  for (const src of [String(subject || ""), String(text || "")]) {
    const flat = src.replace(/\s*\n\s*/g, " ");
    for (const p of pats) { const m = p.exec(flat); if (m && /\d/.test(m[1])) return m[1].replace(/[.-]+$/, ""); }
  }
  return null;
}

function genericKind(subject) {
  const s = String(subject || "");
  if (/out for delivery/i.test(s)) return "out_for_delivery";
  if (/ready for (?:in-store )?pick ?up|ready to pick ?up/i.test(s)) return "out_for_delivery";
  if (/delivered|picked up/i.test(s)) return "delivered";
  if (/shipped|shipping confirmation|on (?:its|the) way|is being shipped|shipment|in transit|has shipped/i.test(s)) return "shipped";
  if (/refund/i.test(s)) return "refund";
  if (/return/i.test(s)) return "return_started";
  if (/cancel/i.test(s)) return "cancelled";
  if (/order|receipt|purchase|confirm|billing summary|thank(?:s| you) for/i.test(s)) return "ordered";
  return null;
}

const INT_LINE = /^\d{1,4}$/;
const MONEY_LINE = /^-?\$\s?[\d,]+\.\d{2}(?:\s*[A-Z]{3})?$/;
const STOP = /^(order subtotal|subtotal|item subtotal|shipping|tax|sales tax|estimated tax|order total|grand total|total|discount|amount paid|payment|transaction summary|shipping and handling)\b/i;
const HEAD = /^(qty|quantity|amount|price|unit price|subtotal|description|item\(s\).*|items? ordered|product details|product|item|total|pick ?up by|status|ship date)$/i;

// Table layout, one cell per line: name, [unit price], qty, price, [line total].
function tableItems(lines) {
  const h = lines.findIndex(l => /^(qty|quantity)$/i.test(l));
  if (h < 0) return [];
  let i = h + 1; while (i < lines.length && HEAD.test(lines[i])) i++;
  const items = []; let names = [], nums = [], moneys = [];
  const flush = () => {
    const nm = names.filter(n => !/^(part|sku|model|item|style)\s*#?\s*:?/i.test(n) && looksLikeName(n)).sort((a, b) => b.length - a.length)[0];
    if (nm && (nums.length || moneys.length)) {
      const qty = nums.length ? Number(nums[0]) || 1 : 1;
      const price = moneys.length >= 2 ? moneys[0] : moneys.length ? Math.round(moneys[0] / qty * 100) / 100 : null;
      items.push({ name: clip(nm), qty, price });
    }
    names = []; nums = []; moneys = [];
  };
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (STOP.test(l)) break;
    if (INT_LINE.test(l)) { nums.push(l); continue; }
    if (MONEY_LINE.test(l)) { moneys.push(money(l)); continue; }
    if (/^\d+\s+(?:years?|months?|days?|yr|mo)$/i.test(l)) continue;
    if (nums.length || moneys.length) flush();
    names.push(l);
    if (names.length > 6) names.shift();
  }
  flush();
  return dedupe(items).slice(0, 40);
}

// Shopify: "JetKVM Mini × 1", then a variant line, then "$42.00".
function shopifyItems(lines) {
  const items = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(.{2,160}?)\s*[×x]\s*(\d{1,4})$/.exec(lines[i]);
    if (!m || !/[a-z]/i.test(m[1])) continue;
    let price = null;
    for (let j = i + 1; j <= Math.min(lines.length - 1, i + 4); j++) { if (STOP.test(lines[j]) || /[×]\s*\d+$/.test(lines[j])) break; const v = money(lines[j]); if (v != null) { price = Math.round(v / (Number(m[2]) || 1) * 100) / 100; break; } }
    items.push({ name: clip(m[1].trim()), qty: Number(m[2]) || 1, price });
  }
  return dedupe(items);
}

function anyItems(lines) {
  let it = shopifyItems(lines);
  if (!it.length) it = tableItems(lines);
  if (!it.length) it = findItems(lines);
  return it;
}

function totalOf(lines) {
  return findTotal(lines) ?? (() => {
    for (let i = 0; i < lines.length; i++) {
      if (/^(amount paid|final cost|initial charge|total charged|payment)\b/i.test(lines[i])) { const v = money(lines[i]) ?? money(lines[i + 1]); if (v != null) return v; }
    }
    return null;
  })();
}

// Web shops (Shopify, Magento, WooCommerce...): any sender, when the subject reads like an order email.
export function parseWebShop({ from, subject, text }) {
  const kind = genericKind(subject);
  if (!kind || !/order|shipment|shipped|deliver|pick ?up/i.test(subject || "")) return { ignore: true };
  const num = orderNumber(subject, text);
  if (!num) return { error: "No order number found" };
  const lines = text.split("\n");
  const items = anyItems(lines);
  const total = kind === "refund" ? null : totalOf(lines);
  if (kind === "ordered" && !items.length) return { error: "Couldn't find the items in this order email" };
  if (items.length === 1 && items[0].price == null && total != null && kind === "ordered") items[0].price = Math.round(total / (items[0].qty || 1) * 100) / 100;
  const tracking = findTracking(text) || ((/tracking number\s*\n\s*([A-Z0-9]{8,34})\b/i.exec(text) || [])[1] ?? null);
  return { store: storeName(from, subject), kind, order_number: num, items, total, refund: kind === "refund" ? findTotal(lines) : null, eta_text: kind === "delivered" ? null : findEta(text), tracking };
}

const DIGITAL = /subscription|membership|monthly|annual|yearly|renew|premium|\bplan\b|domain|hosting|ssl|license|e-?book|digital|download|funds added|gift card|credit|app store|google play|in-app|steam|valve|games?\b|patreon|plex|dynalist|kiswe|stream|software|godaddy|paramount|espn|hulu|disney|netflix|apple services|\bgoogle\b|nintendo|eshop|playstation|xbox/i;

// Receipts for services and subscriptions: saved as already received ("receipt").
export function parseReceipt({ from, subject, text }) {
  if (!/receipt|order|invoice|payment|purchase|charged|billing|updated your subscription|funds added/i.test(subject || "") || /renews soon|will renew|reset|confirm your|verification|code\b|action required|payouts?\b/i.test(subject || "")) return { ignore: true };
  const lines = text.split("\n");
  const num = orderNumber(subject, text);
  if (!num) return { error: "No receipt or order number found" };
  let items = anyItems(lines);
  const pn = lines.map((l, i) => [/^product name\s*:\s*(.+)$/i.exec(l), i]).filter(x => x[0]);
  if (pn.length) items = pn.map(([m, i]) => ({ name: clip(m[1].trim()), qty: 1, price: money(lines[i + 1]) }));
  const total = totalOf(lines);
  const store = storeName(from, subject);
  if (!items.length) { // "Item / Price" header, then the name; or "Name  $9.99/month" on one line
    const h = lines.findIndex((l, i) => /^items?$/i.test(l) && /^price$/i.test(lines[i + 1] || ""));
    if (h >= 0 && looksLikeName(lines[h + 2]) && !/:$/.test(lines[h + 2])) items = [{ name: clip(lines[h + 2]), qty: 1, price: null }];
  }
  if (!items.length) for (const l of lines) {
    const m = /^(.{4,140}?)\s+\$\s?([\d,]+\.\d{2})(?:\s*\/\s*\w+)?$/.exec(l);
    if (m && !STOP.test(l) && !/:\s*\$/.test(l) && looksLikeName(m[1])) { items = [{ name: clip(m[1].trim()), qty: 1, price: Number(m[2].replace(/,/g, "")) }]; break; }
  }
  if (!items.length) items = [{ name: clip(`${store} purchase`), qty: 1, price: total }];
  if (items.length === 1 && items[0].price == null && total != null) items[0].price = Math.round(total / (items[0].qty || 1) * 100) / 100;
  if (/refund/i.test(subject || "")) return { store, kind: "refund", order_number: num, items, refund: total, total: null };
  return { store, kind: "receipt", order_number: num, items, total, eta_text: null, tracking: null };
}

export function parseApple({ from, subject, text }) {
  const s = String(subject || "");
  if (/receipt from apple|your receipt/i.test(s) || /no package will be shipped/i.test(text) || (/being processed|order/i.test(s) && DIGITAL.test(text.slice(0, 3000)) && !/ship to|shipping address|delivers?\b/i.test(text))) {
    const r = parseReceipt({ from, subject, text });
    return r.error ? r : { ...r, store: "Apple" };
  }
  const kind = genericKind(s.replace(/being processed/i, "order"));
  if (!kind) return { ignore: true };
  const num = (/\b(W\d{9,11})\b/.exec(s + "\n" + text) || [])[1];
  if (!num) return { error: "No Apple order number found" };
  const lines = text.split("\n");
  let items = lines.map((l, i) => [/^product name\s*:\s*(.+)$/i.exec(l), i]).filter(x => x[0]).map(([m, i]) => ({ name: clip(m[1].trim()), qty: 1, price: money(lines[i + 1]) }));
  if (!items.length) items = anyItems(lines);
  if (kind === "ordered" && !items.length) return { error: "Couldn't find the items in this Apple order email" };
  return { store: "Apple", kind, order_number: num, items, total: totalOf(lines), eta_text: kind === "delivered" ? null : findEta(text), tracking: findTracking(text) };
}

export function parseBarnesNoble({ subject, text }) {
  const s = String(subject || "");
  const num = (/order\s*#\s*(\d{6,})/i.exec(s) || /order\s*(?:number|#)\s*:?\s*(\d{6,})/i.exec(text) || [])[1];
  if (!num) return /order/i.test(s) ? { error: "No Barnes & Noble order number found" } : { ignore: true };
  let kind = /billing summary/i.test(s) ? (/refund/i.test(text.slice(0, 600)) && !/shipped\/billed/i.test(text) ? "refund" : "ordered") : genericKind(s);
  if (!kind) return { ignore: true };
  const lines = text.split("\n");
  const items = tableItems(lines).length ? tableItems(lines) : findItems(lines);
  const total = totalOf(lines);
  if (kind === "ordered" && !items.length) return { error: "Couldn't find the items in this Barnes & Noble email" };
  return { store: "Barnes & Noble", kind, order_number: num, items, total: kind === "refund" ? null : total, refund: kind === "refund" ? total : null,
    eta_text: /ready for pick ?up/i.test(s) ? "Ready for pickup" : (kind === "delivered" ? null : findEta(text)), tracking: findTracking(text) };
}

// PayPal receipts. If the store's own email for the same purchase also arrives, the two are merged.
export function parsePayPal({ subject, text }) {
  const s = String(subject || "");
  const short = /^(.{2,60}?):\s*\$\s?[\d,]+\.\d{2}\s*[A-Z]{3}$/.exec(s); // newer layout: "Valve Corp.: $14.28 USD"
  if (!short && (!/receipt|you sent|payment to|your payment|purchase/i.test(s) || /you received|money received|request/i.test(s))) return { ignore: true };
  const lines = text.split("\n");
  const flat = text.replace(/\s*\n\s*/g, " ");
  let merchant = (short || /payment to\s+(.{2,60})$/i.exec(s) || /\bmerchant\s*\n\s*([^\n]{2,60})/i.exec(text) || /payment to\s+(.+?)(?:\s+[\w.+-]+@[\w.-]+|\s+note to|\s+transaction id|$)/i.exec(flat) || /receipt from\s+(.+?)\s+(?:#\S+\s+)?for your/i.exec(s) || [])[1];
  if (merchant && /(\.\.\.|…)$/.test(merchant)) merchant = (/\bmerchant\s*\n\s*([^\n]{2,60})/i.exec(text) || [])[1] || merchant.replace(/(\.\.\.|…)$/, ""); // subject cut it short
  if (!merchant) return { error: "Couldn't find who this PayPal payment went to" };
  merchant = merchant.replace(/^[A-Z0-9]{2,6}\s*\*\s*/, "").replace(/\s+#\d+$/, "").replace(/^ebay commerce inc\.?$/i, "eBay").trim();
  if (FOOD.test(merchant) || MEDICAL.test(merchant)) return { ignore: true };
  const num = (/transaction id\s*:?\s*([A-Z0-9]{10,20})\b/i.exec(flat) || [])[1];
  if (!num) return { error: "No PayPal transaction ID found" };
  const total = totalOf(lines) ?? money((/\$\s?[\d,]+\.\d{2}/.exec(s) || [""])[0]);
  const statement = (/appear on your (?:credit card |bank )?statement as\s*"?([^"\n]+)/i.exec(text) || [])[1] || "";
  let items = tableItems(lines);
  if (!items.length) items = [{ name: clip(merchant + " purchase"), qty: 1, price: total }];
  const digital = DIGITAL.test(items.map(i => i.name).join(" ") + " " + merchant + " " + statement);
  for (const it of items) { const w = it.name.split(" "), h = w.length / 2; if (w.length % 2 === 0 && w.slice(0, h).join(" ") === w.slice(h).join(" ")) it.name = w.slice(0, h).join(" "); }
  if (merchant === merchant.toUpperCase() && /[A-Z]{5,}/.test(merchant)) merchant = merchant.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
  return { store: merchant, kind: digital ? "receipt" : "ordered", order_number: num, items, total, payment_only: true, eta_text: null, tracking: null };
}

export function detectExtra(from, subject, text) {
  const f = String(from || "").toLowerCase(), d = domainOf(from);
  if (/(^|\.)paypal\.com$/.test(d)) return "paypal";
  if (/barnesandnoble\.com$/.test(d)) return "barnesnoble";
  if (/(^|\.)apple\.com$/.test(d)) return "apple";
  if (/ebay\.com$/.test(d)) return /you sold|you successfully canceled|your item sold|buyer/i.test(subject || "") ? "skip" : "webshop";
  if (/stripe\.com$/.test(d) || /^invoice\+statements@|^receipts?\+/.test(f.replace(/^.*</, "")) || /powered by stripe/i.test(text || "")) return "receipt";
  if (/^(googleplay-noreply|payments-noreply)@google\.com$/.test(f.replace(/^.*</, "").replace(/>.*$/, ""))) return "receipt";
  if (/(^|\.)(namecheap\.com|wordpress\.com|nintendo\.(com|net)|segplus\.com|paddle\.com|gumroad\.com|squarespace\.com|godaddy\.com|steampowered\.com|playstation\.com|xbox\.com|microsoft\.com|adobe\.com|spotify\.com|netflix\.com)$/.test(d)) return "receipt";
  return "webshop";
}

export const TEMPLATES = [
  { id: "amazon", store: "Amazon", reads: "Ordered, shipped, out for delivery, delivered, returns, refunds", parse: parseAmazon },
  { id: "homedepot", store: "Home Depot", reads: "Order, shipped, ready for pickup, delivered", parse: parseHomeDepot },
  { id: "webshop", store: "Web shops", reads: "Shopify, Magento and similar stores (JetKVM, HardwareStorm...): order, shipped, delivered", parse: parseWebShop },
  { id: "apple", store: "Apple", reads: "Store orders and shipping; developer and App Store receipts", parse: parseApple },
  { id: "barnesnoble", store: "Barnes & Noble", reads: "Billing summary, ready for pickup, shipped", parse: parseBarnesNoble },
  { id: "paypal", store: "PayPal", reads: "Payment receipts (merged with the store's own email when both arrive)", parse: parsePayPal },
  { id: "receipt", store: "Receipts & subscriptions", reads: "Stripe receipts, Namecheap, WordPress.com, Google Play, Nintendo and similar. Saved as already received", parse: parseReceipt }
];

// Main entry: raw email in, parsed result out.
export function parseEmail({ from, to, subject, html, text, altText }) {
  const body = text && text.trim() ? tidy(text) : htmlToText(html);
  const r = parseBody({ from, to, subject, body });
  // Gmail: when the HTML version can't be read, try the plain-text version of the same email.
  if (r.error && altText && altText.trim()) { const r2 = parseBody({ from, to, subject, body: tidy(altText) }); if (!r2.error) return r2; }
  return r;
}

function parseBody({ from, to, subject, body }) {
  const u = unwrapForward({ from, to, subject, text: body });
  const meta = { from: u.from, subject: u.subject, to: u.to, body: u.text, forwarded: u.forwarded };
  if (isSkipped(u.from, u.subject, u.text)) return { ignore: true, template: "skip", ...meta };
  const storeId = detectStore(u.from) || detectExtra(u.from, u.subject, u.text);
  if (storeId === "skip") return { ignore: true, template: "skip", ...meta };
  const t = TEMPLATES.find(x => x.id === storeId);
  const r = t.parse({ from: u.from, subject: u.subject, text: u.text });
  return { ...r, template: storeId, ...meta };
}

// Keyword rules -> suggested project. rules: [{ id, words: [..], project_id, only_who }]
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
