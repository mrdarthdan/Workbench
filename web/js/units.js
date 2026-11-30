// Units of measure. Each item keeps stock in one unit (its "stock unit"). Anything typed in another
// unit is converted: fixed conversions (ft -> in, lb -> oz, dozen -> each) work for every item;
// package units (pack, box, roll...) need the item's own size, e.g. "1 pack = 150 set".
import { esc } from "./app.js";

// id, label, group, dimension, factor to the dimension's base (each, in, oz, fl oz, sq in)
const U = [
  ["each", "each", "Count", "count", 1], ["pair", "pair", "Count", "count", 2], ["dozen", "dozen", "Count", "count", 12], ["gross", "gross", "Count", "count", 144],
  ["piece", "piece", "Count", null], ["set", "set", "Count", null], ["sheet", "sheet", "Count", null], ["card", "card", "Count", null],
  ["pack", "pack", "Package", null], ["box", "box", "Package", null], ["case", "case", "Package", null], ["bag", "bag", "Package", null],
  ["bundle", "bundle", "Package", null], ["kit", "kit", "Package", null], ["carton", "carton", "Package", null], ["roll", "roll", "Package", null],
  ["spool", "spool", "Package", null], ["bottle", "bottle", "Package", null], ["can", "can", "Package", null], ["tube", "tube", "Package", null],
  ["cartridge", "cartridge", "Package", null], ["pallet", "pallet", "Package", null],
  ["in", "inch (in)", "Length", "length", 1], ["ft", "foot (ft)", "Length", "length", 12], ["yd", "yard (yd)", "Length", "length", 36],
  ["mm", "millimeter (mm)", "Length", "length", 1 / 25.4], ["cm", "centimeter (cm)", "Length", "length", 1 / 2.54], ["m", "meter (m)", "Length", "length", 39.3701],
  ["oz", "ounce (oz)", "Weight", "weight", 1], ["lb", "pound (lb)", "Weight", "weight", 16], ["g", "gram (g)", "Weight", "weight", 0.035274], ["kg", "kilogram (kg)", "Weight", "weight", 35.274],
  ["floz", "fluid ounce (fl oz)", "Volume", "volume", 1], ["cup", "cup", "Volume", "volume", 8], ["pt", "pint (pt)", "Volume", "volume", 16], ["qt", "quart (qt)", "Volume", "volume", 32],
  ["gal", "gallon (gal)", "Volume", "volume", 128], ["ml", "milliliter (mL)", "Volume", "volume", 0.033814], ["l", "liter (L)", "Volume", "volume", 33.814],
  ["sqin", "square inch (sq in)", "Area", "area", 1], ["sqft", "square foot (sq ft)", "Area", "area", 144], ["sqyd", "square yard (sq yd)", "Area", "area", 1296], ["sqm", "square meter (sq m)", "Area", "area", 1550]
].map(([id, label, group, dim, f]) => ({ id, label, group, dim, f }));
const GROUPS = ["Count", "Package", "Length", "Weight", "Volume", "Area"];
const SHORT = { floz: "fl oz", sqin: "sq in", sqft: "sq ft", sqyd: "sq yd", sqm: "sq m", ml: "mL", l: "L" };
const PLURAL = { each: "each", piece: "pieces", set: "sets", sheet: "sheets", card: "cards", pair: "pairs", dozen: "dozen", gross: "gross", pack: "packs", box: "boxes", case: "cases", bag: "bags", bundle: "bundles", kit: "kits", carton: "cartons", roll: "rolls", spool: "spools", bottle: "bottles", can: "cans", tube: "tubes", cartridge: "cartridges", pallet: "pallets", cup: "cups" };

export const unitInfo = id => U.find(u => u.id === String(id || "").toLowerCase());
export const isPackage = id => unitInfo(id)?.group === "Package";
// "3 sets", "1 pack", "2.5 ft"
export function unitName(id, qty = 2) {
  const k = String(id || "each"); const u = unitInfo(k);
  if (!u) return k;
  if (SHORT[u.id]) return SHORT[u.id];
  if (u.dim && u.dim !== "count") return u.id;
  return Number(qty) === 1 ? u.id : (PLURAL[u.id] || u.id + "s");
}
export const fmtQty = (q, unit) => `${+Number(q || 0).toFixed(3)} ${unitName(unit, q)}`;

// Package sizes on an item: [{ unit: "pack", per: 150 }] meaning 1 pack = 150 of the stock unit.
export const packsOf = item => Array.isArray(item?.pack_sizes) ? item.pack_sizes.filter(p => p && p.unit && Number(p.per) > 0) : [];

// Converts qty in `from` to the item's stock unit. Returns null when there's no known way.
export function toBase(qty, from, base, packs = []) {
  qty = Number(qty); from = String(from || base); base = String(base || "each");
  if (from === base) return qty;
  const p = packs.find(x => x.unit === from);
  if (p) return qty * Number(p.per);
  const a = unitInfo(from), b = unitInfo(base);
  if (a?.dim && b?.dim && a.dim === b.dim) return qty * a.f / b.f;
  return null;
}

// Units that make sense for an item: its stock unit, units of the same kind, its package sizes,
// then every other package unit (choosing one asks for its size).
export function unitsFor(base, packs = []) {
  const b = unitInfo(base);
  const same = b?.dim ? U.filter(u => u.dim === b.dim && u.id !== b.id).map(u => u.id) : [];
  const known = packs.map(p => p.unit);
  const other = U.filter(u => u.group === "Package" && !known.includes(u.id) && u.id !== base).map(u => u.id);
  return { base, same, known, other };
}

// A full grouped <select> for choosing a stock unit.
export function unitSelect(name, sel = "each", attrs = "") {
  const custom = sel && !unitInfo(sel) ? `<option value="${esc(sel)}" selected>${esc(sel)}</option>` : "";
  return `<select class="i" name="${name}" ${attrs}>${custom}${GROUPS.map(g => `<optgroup label="${g}">${U.filter(u => u.group === g).map(u => `<option value="${u.id}" ${u.id === sel ? "selected" : ""}>${esc(u.label)}</option>`).join("")}</optgroup>`).join("")}</select>`;
}

// Quantity + unit for one item, with a "1 pack = __ sets" box that appears when a new package unit is picked.
// opts: { prefix, qty, unit, base, packs, label, allowAnyBase }
export function qtyUnitHTML(o) {
  const { base, packs = [] } = o; const p = o.prefix || "qu";
  const u = unitsFor(base, packs); const sel = o.unit || base;
  const opt = (id, extra = "") => `<option value="${id}" ${id === sel ? "selected" : ""}>${esc(unitName(id, 2))}${extra}</option>`;
  return `<div class="stack" style="gap:6px" data-qu="${p}">
    <div class="row" style="flex-wrap:nowrap;align-items:flex-end">
      <label class="f" style="flex:0 0 110px">${esc(o.label || "How many")}<input class="i" name="${p}_q" type="number" step="any" min="0" inputmode="decimal" value="${o.qty ?? 1}" required></label>
      <label class="f grow">Unit<select class="i" name="${p}_u">
        <optgroup label="Stock unit">${opt(base)}</optgroup>
        ${u.known.length ? `<optgroup label="Package sizes">${packs.map(k => opt(k.unit, ` (${+k.per} ${unitName(base, k.per)})`)).join("")}</optgroup>` : ""}
        ${u.same.length ? `<optgroup label="Converts">${u.same.map(id => opt(id)).join("")}</optgroup>` : ""}
        <optgroup label="New package size">${u.other.map(id => opt(id)).join("")}</optgroup>
      </select></label>
    </div>
    <div class="row" data-per style="flex-wrap:nowrap;align-items:center;display:none"><span class="small">1 <b data-pername></b> =</span><input class="i" name="${p}_per" type="number" step="any" min="0" style="width:110px" aria-label="Units per package"><span class="small">${esc(unitName(base, 2))}</span></div>
    <div class="small muted" data-conv></div>
  </div>`;
}
export function wireQtyUnit(root, o) {
  const p = o.prefix || "qu"; const box = root.querySelector(`[data-qu="${p}"]`); if (!box) return;
  const q = box.querySelector(`[name="${p}_q"]`), u = box.querySelector(`[name="${p}_u"]`), per = box.querySelector(`[name="${p}_per"]`);
  const paint = () => {
    const known = toBase(1, u.value, o.base, o.packs || []);
    const needPer = known == null;
    box.querySelector("[data-per]").style.display = needPer ? "flex" : "none";
    box.querySelector("[data-pername]").textContent = unitName(u.value, 1);
    per.required = needPer;
    const r = readQtyUnit(root, o);
    box.querySelector("[data-conv]").textContent = r && r.base != null && u.value !== o.base ? `= ${fmtQty(r.base, o.base)}` : "";
    o.onChange?.(r);
  };
  q.addEventListener("input", paint); u.addEventListener("change", paint); per.addEventListener("input", paint);
  paint();
}
// Returns { base, qty, unit, newPack } where base is in the stock unit (null if a package size is missing).
export function readQtyUnit(root, o) {
  const p = o.prefix || "qu"; const box = root.querySelector(`[data-qu="${p}"]`); if (!box) return null;
  const qty = Number(box.querySelector(`[name="${p}_q"]`).value) || 0, unit = box.querySelector(`[name="${p}_u"]`).value;
  let packs = o.packs || [], newPack = null;
  if (toBase(1, unit, o.base, packs) == null) {
    const per = Number(box.querySelector(`[name="${p}_per"]`).value);
    if (per > 0) { newPack = { unit, per }; packs = [...packs, newPack]; }
  }
  return { qty, unit, base: toBase(qty, unit, o.base, packs), newPack };
}
