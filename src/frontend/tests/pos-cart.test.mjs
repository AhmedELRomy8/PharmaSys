import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";

test("Selling-unit dropdown preserves the pack price and shares one stock balance", async (t) => {
  globalThis.document = { documentElement: { dataset: {} } };
  globalThis.window = new EventTarget();
  const server = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    configFile: false,
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(async () => {
    await server.close();
    delete globalThis.document;
    delete globalThis.window;
  });
  const { putUnit, unitsFor, saleLines, paymentTotals, checkoutPayment } =
    await server.ssrLoadModule("/src/posCart.ts");
  const item = {
    id: 15,
    dosage_form: "Tablet",
    package_unit: "Box",
    strips_per_pack: 3,
    pieces_per_strip: 10,
    unit_price: 60,
    stock_quantity: 1,
    loose_units: 0,
  };
  let cart = putUnit([], item, "pack");
  for (const [unit, price] of [
    ["strip", 20],
    ["piece", 2],
    ["pack", 60],
    ["strip", 20],
  ]) {
    cart = putUnit(cart, cart[0], unit, cart[0]);
    assert.equal(cart[0].salePrice, price);
    assert.equal(cart[0].unit_price, 60);
  }
  cart = putUnit(cart, item, "piece");
  cart[1].quantity = 3;
  assert.equal(unitsFor(cart, item).find((u) => u.kind === "piece").max, 17);
  assert.equal(putUnit(cart, cart[1], "pack", cart[1]), cart);
  assert.deepEqual(
    saleLines(cart).map((line) => [
      line.sale_unit,
      line.expected_price,
      line.expected_pack_factor,
      line.expected_unit_factor,
    ]),
    [
      ["strip", 20, 30, 10],
      ["piece", 2, 30, 1],
    ],
  );
  assert.deepEqual(paymentTotals(cart, 1, 10, 12), { subtotal: 26, taxAmount: 2.5, amountDue: 39.5 });
  cart = putUnit(cart, cart[0], "piece", cart[0]);
  assert.equal(cart.length, 1);
  assert.equal(cart[0].quantity, 4);
  assert.deepEqual(paymentTotals(cart, 0, 0), { subtotal: 8, taxAmount: 0, amountDue: 8 });
  assert.deepEqual(
    unitsFor([], { ...item, strips_per_pack: 1, pieces_per_strip: 1 }).map((u) => u.kind),
    ["pack"],
  );
  assert.equal(
    unitsFor([], { ...item, stock_quantity: 0, loose_units: 3 }).find((u) => u.enabled).kind,
    "piece",
  );

  const { cashLine, cashPrice, lineKey, unitKeys } = await server.ssrLoadModule("/src/posCart.ts");
  assert.deepEqual(unitKeys, { F4: "pack", F5: "strip", F6: "piece" });
  const first = { ...cashLine(1), salePrice: cashPrice("١٢٫٥٠"), quantity: 2 };
  const second = { ...cashLine(2), salePrice: cashPrice("0.05") };
  assert.notEqual(lineKey(first), lineKey(second));
  assert.deepEqual(saleLines([first, second]), [
    { sale_unit: "cash", cash_price: 12.5, quantity: 2 },
    { sale_unit: "cash", cash_price: 0.05, quantity: 1 },
  ]);
  for (const value of ["", "-10", "0.005", "1e2", "5..2", "10000000000"]) assert.equal(cashPrice(value), 0);
  assert.deepEqual(paymentTotals([...cart, first, second], 3, 0), {
    subtotal: 33.05,
    taxAmount: 0,
    amountDue: 30.05,
  });
  assert.equal(unitsFor([...cart, first, second], item).find((u) => u.kind === "piece").max, 26);

  await t.test(
    "In-store customers can owe all or part of the bill, delivery and walk-ins require full payment",
    () => {
      for (const value of [null, "", "0"]) {
        const payment = checkoutPayment(100, value, true, false);
        assert.equal(payment.received, 0);
        assert.equal(payment.difference, -100);
        assert.equal(payment.onAccount, true);
      }
      const partial = checkoutPayment(100.1, "30.20", true, false);
      assert.equal(partial.difference, -69.9);
      assert.equal(partial.onAccount, true);
      assert.equal(checkoutPayment(100, "100", true, false).onAccount, false);
      assert.equal(checkoutPayment(100, "125", true, false).difference, 25);
      for (const [registered, delivery] of [
        [false, false],
        [false, true],
        [true, true],
      ]) {
        assert.equal(checkoutPayment(100, null, registered, delivery).received, 100);
        assert.equal(checkoutPayment(100, "30", registered, delivery).onAccount, false);
      }
    },
  );

  const { paymentIssue, hasDeliveryContact, isExpired } = await server.ssrLoadModule("/src/pos/saleRules.ts");
  await t.test("Partial payment, discount and delivery guards keep their priority", () => {
    const valid = {
      cart: [], subtotal: 100, discountAmount: 0, delivery: false,
      deliveryFee: 0, difference: 0, onAccount: false,
    };
    assert.equal(paymentIssue(valid), "");
    assert.equal(paymentIssue({ ...valid, difference: -0.01 }), "Cash received is below the total.");
    assert.equal(paymentIssue({ ...valid, difference: -0.01, onAccount: true }), "");
    assert.equal(paymentIssue({ ...valid, discountAmount: 100 }), "");
    assert.equal(paymentIssue({ ...valid, discountAmount: 100.01 }), "Check the discount.");
    assert.equal(paymentIssue({ ...valid, delivery: true, deliveryFee: -1 }), "Check the delivery fee.");
    assert.match(paymentIssue({ ...valid, cart: [{ saleUnit: "cash", salePrice: 0 }] }), /valid price/);
    assert.equal(hasDeliveryContact(" ", "1234567"), false);
    assert.equal(hasDeliveryContact("Street", "123 456"), false);
    assert.equal(hasDeliveryContact("Street", "(123) 4567"), true);
  });

  await t.test("Expiry is exclusive on the pharmacy calendar day", () => {
    assert.equal(isExpired({ expiry_date: "2028-02-29" }, "2028-02-28"), false);
    assert.equal(isExpired({ expiry_date: "2028-02-29" }, "2028-02-29"), true);
    assert.equal(isExpired({ expiry_date: null }, "2028-02-29"), false);
  });

  await t.test("Purchase returns share counter availability across lots", async () => {
    const { selectRemaining, selectedLines } = await server.ssrLoadModule("/src/returnSelection.ts");
    const shared = { medicine_id: 3, counter: 4, counter_stock: 4, remaining: 5, warehouse: 2 };
    const lots = [{ ...shared, id: 1 }, { ...shared, id: 2 }];
    const supplier = selectRemaining(lots, false);
    assert.deepEqual(selectedLines(lots, supplier), [
      { line_id: 1, quantity: 5, counter_quantity: 3, expires: null },
      { line_id: 2, quantity: 3, counter_quantity: 1, expires: null },
    ]);
    const customer = selectRemaining(lots, true);
    assert.deepEqual(customer[2], { quantity: 5, counter_quantity: 0, expires: "" });
    assert.deepEqual(selectedLines(lots, {}), []);
  });
});
