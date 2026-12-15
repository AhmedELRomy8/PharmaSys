const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const crypto = require("node:crypto");
const {execFileSync} = require("node:child_process");
const path = require("node:path");
const {hostServer,clientServer,validate,probe,listen,stop} = require("./station-link.cjs");

const executable = path.resolve(__dirname,"../../backend/dist/PharmaSysBackend/PharmaSysBackend.exe");
const issue = () => JSON.parse(execFileSync(executable,["--station-certificate"],{windowsHide:true}));
test("TLS connection, pairing, shared records and local-only routes",async()=>{
  const identity = {version:1, address:"127.0.0.1", token:crypto.randomBytes(32).toString("hex"), ...issue()};
  assert.throws(()=>validate({...identity,address:"1.2.3.4"}));
  const link = validate({...identity,address:"192.168.1.2"});
  assert.equal(link.key,undefined);
  link.address=identity.address;
  let record = "empty";
  const api = http.createServer((req,res)=>{
    if(req.url==="/api/health")return res.end("ok");
    assert.equal(req.headers["x-pharmasys-device"],undefined);
    assert.equal(req.headers.authorization,"Bearer example");
    const chunks=[];
    req.on("data",chunk=>chunks.push(chunk));
    req.on("end",()=>{
      if(req.method==="POST")record=Buffer.concat(chunks).toString();
      res.end(record);
    });
  });
  const main = hostServer(identity,await listen(api,"127.0.0.1",0));
  const client = clientServer(link);
  try {
    await listen(main,"127.0.0.1",47861);
    await probe(link);
    await assert.rejects(probe({...link,token:"0".repeat(64)}));
    await assert.rejects(probe({...link,cert:issue().cert}));
    const url = "http://127.0.0.1:"+await listen(client,"127.0.0.1",0)+"/api/";
    const headers={origin:"app://pharmasys",authorization:"Bearer example"};
    assert.equal((await fetch(url+"health")).status,403);
    assert.equal((await fetch(url+"setup/admin",{method:"POST",headers})).status,403);
    assert.equal((await fetch(url+"workstation/backup",{headers})).status,403);
    assert.equal((await fetch(url+"sales",{method:"OPTIONS",headers})).status,204);
    await fetch(url+"sales",{method:"POST",headers,body:"shared record"});
    assert.equal(record,"shared record");
    assert.equal(await (await fetch(url+"sales",{headers})).text(),record);
    assert.equal((await fetch(url+"reports/sales.csv?start_date=2026-12-15",{headers})).status,200);
    stop(main);
    assert.equal((await fetch(url+"sales",{headers})).status,503);
  } finally {
    stop(api);stop(client);if(main.listening)stop(main);
  }
});
