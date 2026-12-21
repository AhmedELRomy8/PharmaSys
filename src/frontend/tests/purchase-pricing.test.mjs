import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";

test("Month-only purchase expiry and two-way pharmacy pricing", async (t) => {
  const server = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    configFile: false,
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { expiryInput, expiryMonth, displayExpiry, validExpiry, initialPrices, editPrice, unitCost } =
    await server.ssrLoadModule("/src/purchasePricing.ts");
  const type = (digits) => [...digits].reduce((current, digit) => expiryInput(current + digit, true), "");
  assert.equal(type("0228"), "02/2028");
  assert.equal(type("٠٢٢٨"), "02/2028");
  assert.equal(type("1229"), "12/2029");
  assert.equal(type("022028"), "02/2028");
  assert.equal(type("02/2028"), "02/2028");
  assert.equal(expiryInput("0228"), "02/2028");
  assert.equal(expiryMonth("0228"), "2028-02");
  assert.equal(displayExpiry(type("0220")), "02/2020");
  assert.equal(expiryMonth("0028"), "");
  assert.equal(expiryMonth("1328"), "");
  assert.equal(expiryMonth("022"), "");
  assert.equal(validExpiry("0228", "2028-02-28"), true);
  assert.equal(validExpiry("0228", "2028-02-29"), false);
  assert.equal(expiryInput("٠١٢٠٢٧"), "01/2027");
  assert.equal(expiryMonth("1/2027"), "2027-01");
  assert.equal(displayExpiry("2032-02-29"), "02/2032");
  assert.equal(expiryMonth("13/2032"), "");
  assert.equal(expiryMonth("01/23"), "");
  assert.equal(validExpiry("02/2032", "2032-02-28"), true);
  assert.equal(validExpiry("02/2032", "2032-02-29"), false);
  let line = initialPrices(100, null);
  line = editPrice(line, "cost", "75");
  assert.equal(line.discount, "25");
  line = editPrice(line, "discount", "20");
  assert.equal(line.cost, "80.00");
  assert.equal(editPrice(line, "retail_price", "120").cost, "96.00");
  assert.equal(unitCost(line), 8000);
  assert.equal(unitCost(editPrice(line, "vat", "3.50")), 8350);
  assert.equal(unitCost({ ...line, vat: "14", vatMode: "percent" }), 9120);
  assert.equal(editPrice(initialPrices(10.05, null), "discount", "10").cost, "9.05");
  assert.equal(editPrice(initialPrices(600, null), "cost", "555.55").discount, "7.41");
});
