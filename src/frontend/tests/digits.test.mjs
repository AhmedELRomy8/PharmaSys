import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const otherDigits = /[\u0660-\u0669\u06f0-\u06f9]/;
const root = fileURLToPath(new URL("../", import.meta.url));
const stamp = "2026-12-15T10:34:00Z";

test("Both interface and receipt languages keep 0-9 and their own text direction", async t => {
  globalThis.document = { documentElement: {dataset: {}} };
  globalThis.window = Object.assign(new EventTarget(), {localStorage: {removeItem() {}}});
  const server = await createServer({
    root, configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true }, appType: "custom",
  });
  t.after(async () => {
    await server.close();
    delete globalThis.document;
    delete globalThis.window;
  });
  const load = path => server.ssrLoadModule("/src/" + path);
  const settings = await load("preferences.ts");
  const format = await load("format.ts");
  const { packageBarcode } = await load("barcodes.ts");
  const { ReceiptPaper, standardLayout } = await load("components/ThermalReceipt.tsx");
  const { InvoicePaper } = await load("components/PurchaseRecords.tsx");
  const { blankDraft } = await load("purchasing.ts");
  const { currency } = await load("components/OperationsUI.tsx");

  assert.doesNotMatch(readFileSync(root + "src/ar.json", "utf8"), otherDigits);
  assert.equal(packageBarcode(" \u0660\u0661\u0662\u0663\u0664\u06f5\u06f6\u06f7\u06f8\u06f9 "), "0123456789");
  const layout = { ...standardLayout, phone: "\u0660\u0661\u0662\u0663", name: "Pharmacy \u06f5" };
  const sale = {
    invoice_number: "INV-023", payment_method: "CASH", created_at: stamp, customer_name: "QA",
    subtotal: 125.25, tax: 0, discount: 0, total: 125.25, amount_received: 130, change_due: 4.75,
    items: [{ medicine_name: "QA \u0665", barcode:"0123", quantity: 3, unit_price: 41.75, line_total: 125.25 }],
  };
  const draft = { ...blankDraft(), reference:"REF-\u0668", lines:[{
    key: "1", name:"QA \u06f5", batch:"B-\u0664", quantity:"3", cost:"41.75", expires:"2027-10-01",
  }] };
  for (const language of ["ar", "en"]) {
    for (const receiptLanguage of ["ar", "en"]) {
      settings.previewPrefs({ language, receiptLanguage });
      assert.equal(document.documentElement.dir, language === "ar" ? "rtl" : "ltr");
      assert.equal(new Intl.NumberFormat(settings.locale()).resolvedOptions().numberingSystem, "latn");
      const values = [
        (1234567890).toLocaleString(settings.locale()), currency(1234.50), format.formatCurrency(123.45),
        format.formatCompactCurrency(12345), format.formatDate("2026-12-15"), format.formatTime(stamp),
        format.formatDateTime(stamp), format.formatReceiptDateTime(stamp, receiptLanguage),
      ];
      for (const value of values) {
        assert.match(value, /[0-9]/);
        assert.doesNotMatch(value, otherDigits);
      }
      assert.match(format.formatDate("2026-12-15"), language === "ar" ? /\p{Script=Arabic}/u : /Dec/);
      for (const element of [
        createElement(ReceiptPaper, { layout, sale, operator:"QA" }),
        createElement(InvoicePaper, { layout, draft, stock:{suppliers:[], warehouses:[]} }),
      ]) {
        const html = renderToStaticMarkup(element);
        assert.match(html, receiptLanguage === "ar" ? /dir="rtl"/ : /dir="ltr"/);
        assert.match(html, /125\.25/);
        assert.match(html, /0123/);
        assert.doesNotMatch(html, otherDigits);
      }
    }
  }
});
