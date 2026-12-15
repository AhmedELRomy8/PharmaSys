import { englishDigits } from "./digits";
import { bi, locale, prefs } from "./preferences";
import { formatReceiptDateTime } from "./format";
import { cellText, totalsFor, type ReportCell, type ReportTable } from "./reportGrid";

type Key = ReportTable["key"] | "empty";
type Grid = Pick<ReportTable, "title" | "headings" | "rows"> & {
  key: Key;
  total?: ReportCell[] | null;
  note?: string;
};

// Widths are percentages in reading order (right to left when printing in Arabic).
const widths: Partial<Record<Key, number[]>> = {
  summary: [27, 23, 27, 23],
  daily: [16, 9, 11, 11, 11, 13, 15, 14],
  weekly: [36, 16, 24, 24],
  stock: [36, 19, 11, 11, 14, 9],
  sold: [15, 16, 32, 11, 12, 14],
  received: [14, 10, 13, 28, 9, 12, 14],
  customer_returns: [15, 16, 15, 29, 11, 14],
  supplier_returns: [15, 16, 15, 29, 11, 14],
  movements: [15, 13, 18, 14, 14, 13, 13],
  handovers: [8, 13, 12, 10, 11, 11, 10, 10, 15],
};

function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text?: string) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = englishDigits(text);
  return el;
}

function masthead(title: string, period: string, search: string, continuation = false) {
  const header = node("header", continuation ? "report-mast report-part" : "report-mast");
  const main = node("div");
  main.append(node("h1", "", title), node("p", "", period));
  if (search) main.append(node("p", "report-query", bi("Search · ", "نتائج البحث · ") + search));
  const meta = node("div", "report-meta");
  const brand = node("strong", "report-brand", "PharmaSys");
  brand.dir = "ltr";
  meta.append(brand, node("p", "", bi("Amounts in EGP", "المبالغ بالجنيه المصري")));
  header.append(main, meta);
  return header;
}

function adapt(table: ReportTable): Grid {
  const {key, title, headings, rows} = table;
  if (key === "summary" && rows.length === 6) {
    return {key, title, note:table.note, headings: [...headings, ...headings],
      rows: [0, 2, 4].map(i => [...rows[i], ...rows[i + 1]])};
  }
  if (key === "balance" || key === "payments") {
    const columns = [...rows];
    if (key === "payments") columns.push([bi("Net sales", "صافي المبيعات"), totalsFor(table)![1]]);
    return {key, title, headings: columns.map(c => cellText(c[0])), rows: [columns.map(c => c[1])]};
  }
  const grid: Grid = {...table, total: totalsFor(table)};
  if (key === "stock") {
    grid.title = bi("Stock on hand", "أرصدة المخزون");
    grid.note = bi("As of retrieval", "الكميات المتاحة وقت الاستعلام");
  } else if (key === "daily") {
    grid.headings = [...headings];
    grid.headings[7] = bi("Costed / total", "فواتير بتكلفة مسجّلة");
  }
  return grid;
}

function addCell(tr: HTMLTableRowElement, value: ReportCell, key: Key, index: number) {
  const td = tr.insertCell();
  const text = cellText(value, true);
  const money = typeof value === "object" && "piastres" in value;
  const numeric = money || typeof value === "number" || /^[0-9,.%/ ]+$/.test(text);
  const barcode = key === "stock" && index === 1;
  const product = (key === "stock" && index === 0) ||
    (key === "sold" && index === 2) ||
    (["received","customer_returns","supplier_returns"].includes(key) && index === 3);
  if (product) td.className = "grid-product";
  if (barcode) td.className = "grid-code";
  if (numeric) td.classList.add("grid-number");
  if (money && text.length > 10) td.classList.add("grid-long");
  const timed = typeof value === "object" && "stamp" in value;
  const parts = timed ? text.split("\n") : product ? text.split(" · ") : [text];
  if (product && prefs.language === "ar" && parts.length === 2 && /\p{Script=Arabic}/u.test(parts[1])) {
    parts.reverse();
  }
  for (const [i, part] of parts.entries()) {
    const content = node("bdi", i ? "grid-secondary" : "", part);
    content.dir = numeric || timed || barcode ? "ltr" : "auto";
    td.append(content);
  }
}

function render(grid: Grid, index: number) {
  const {key, title, headings, rows, total} = grid;
  const table = node("table", "report-grid grid-" + key);
  table.setAttribute("aria-label", title);
  if (rows.length <= 4) table.classList.add("grid-short");
  const sizes = widths[key];
  if (sizes && sizes.length === headings.length) {
    const group = node("colgroup");
    for (const percent of sizes) {
      const col = node("col");
      col.style.width = percent + "%";
      group.append(col);
    }
    table.append(group);
  }

  // Both rows repeat together if a long table continues onto another sheet.
  const head = table.createTHead();
  const caption = node("th", "grid-title");
  caption.colSpan = headings.length;
  const line = node("div");
  line.append(node("span", "grid-index", String(index).padStart(2, "0")), node("h2", "", title));
  if (grid.note) line.append(node("span", "grid-note", grid.note));
  caption.append(line);
  head.insertRow().append(caption);
  const labels = head.insertRow();
  for (const heading of headings) {
    const th = node("th", "", heading);
    th.scope = "col";
    labels.append(th);
  }
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    row.forEach((value, i) => addCell(tr, value, key, i));
  }
  if (total) {
    const tr = body.insertRow();
    tr.className = "grid-total";
    const span = total.findIndex((cell, i) => i > 0 && cell !== "");
    const label = tr.insertCell();
    label.colSpan = span;
    label.textContent = String(total[0]);
    for (let i = span; i < total.length; i++) addCell(tr, total[i], key, i);
  }
  return table;
}

export function buildDocument(title: string, period: string, tables: ReportTable[], search = "") {
  const paper = node("section", "report-paper report-document");
  paper.lang = locale();
  paper.dir = prefs.language === "ar" ? "rtl" : "ltr";
  paper.append(masthead(title, period, search));
  const empty = tables.filter(t => !t.rows.length);
  const grids = tables.filter(t => t.rows.length).map(adapt);
  // Include every selected section, even when it has no rows.
  for (let i = 0; i < empty.length; i += 4) {
    const group = empty.slice(i, i + 4);
    grids.push({key:"empty", title:search ? bi("No matches", "أقسام بدون نتائج مطابقة") :
      bi("Sections with no records", "أقسام بدون سجلات"),
      headings:group.map(t => t.title), rows:[group.map(() => bi("No records", "لا توجد سجلات"))]});
  }
  const overview = ["summary","payments","daily","weekly"];
  // Separate the full sales overview from detailed ledgers, whatever the date range.
  const separateDetails = overview.every((key,i) => grids[i]?.key === key) &&
    grids.some(grid => grid.key === "stock" || grid.key === "balance");
  grids.forEach((grid, i) => {
    if (separateDetails && i === overview.length) {
      paper.append(masthead(bi("Activity and balances", "تفاصيل العمليات والأرصدة"), period, search, true));
    }
    paper.append(render(grid, i + 1));
  });
  const footer = node("div", "report-issued");
  footer.append(node("span", "", bi("Printed in Cairo time", "وقت الطباعة بتوقيت القاهرة")),
    node("bdi", "", formatReceiptDateTime(new Date().toISOString(), prefs.language)));
  paper.append(footer);
  return paper;
}
