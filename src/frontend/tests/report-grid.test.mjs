import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";

test("Report totals use only the displayed rows and keep signs and fractions", async t => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  globalThis.document = { documentElement: {dataset:{}} };
  globalThis.window = Object.assign(new EventTarget(), {localStorage: {removeItem() {}}});
  const server = await createServer({root, configFile:false, appType:"custom",
    server:{middlewareMode:true,hmr:false,ws:false,watch:null}, optimizeDeps:{noDiscovery:true}});
  t.after(async () => {
    await server.close();
    delete globalThis.document;
    delete globalThis.window;
  });
  const {amount, cellText, totalsFor} = await server.ssrLoadModule("/src/reportGrid.ts");
  const {reportTables} = await server.ssrLoadModule("/src/reportPrinting.ts");
  const {previewPrefs} = await server.ssrLoadModule("/src/preferences.ts");
  const d = {report_date:"2026-01-04",invoice_count:2,costed_invoice_count:1,
    total_revenue:123.45,cash_revenue:110.10,card_revenue:13.11,gross_profit:50.25};
  const report = {...d, start_date:"2026-01-04",end_date:"2026-01-05",uncosted_invoice_count:1,
    daily:[d,{...d,report_date:"2026-01-05",gross_profit:null,costed_invoice_count:0}]};
  for (const language of ["en","ar"]) {
    previewPrefs({language});
    const [daily,payments] = await reportTables(report,["daily","payments"],"",new AbortController().signal);
    const summary = totalsFor(daily);
    assert.equal(summary[1], 4);
    assert.deepEqual(summary[4], amount(.48));
    assert.deepEqual(summary[6], amount(50.25));
    assert.equal(cellText(summary[7]), "1 / 4");
    assert.ok(daily.note);
    assert.equal(cellText(totalsFor(payments)[1], true), "123.45");
    assert.deepEqual(totalsFor({...payments, rows:payments.rows.slice(-1)})[1], amount(.24));
    assert.equal(totalsFor({...payments, rows:[]}), null);
    const paymentsOut = [["t","p","r","a",amount(-70.35),amount(0),amount(10)],
                         ["t","s","q","b",amount(14.15),amount(3.36),amount(-8)]];
    const cash = totalsFor({key:"movements", headings:Array(7).fill(""), rows:paymentsOut});
    assert.deepEqual(cash.slice(4),[amount(-56.20),amount(3.36),amount(2)]);
    assert.equal(cellText(cash[4],true),"-56.20");
    const item = ["t","ref","vendor","item",50,amount(50),amount(2500)];
    const purchase = {key:"received", headings:Array(7).fill(""), rows:[item,item]};
    const totals = totalsFor(purchase);
    assert.equal(totals[4],"");
    assert.equal(totals[5],"");
    assert.equal(cellText(totals[6],true),"5,000.00");
    assert.equal(totalsFor({...purchase,key:"stock"}),null);
  }
});
