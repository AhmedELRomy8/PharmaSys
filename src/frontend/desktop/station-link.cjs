"use strict";

const crypto = require("node:crypto");
const http = require("node:http");
const https = require("node:https");
const net = require("node:net");
const os = require("node:os");
const fs = require("node:fs/promises");
const path = require("node:path");

const PORT = 47861;
const SERVER = "station.pharmasys.local";
const ORIGIN = "app://pharmasys";

function privateAddress(ip) {
  return net.isIPv4(ip) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
}

function addresses() {
  return Object.values(os.networkInterfaces()).flat().filter(i => !i.internal && privateAddress(i.address))
    .map(i => i.address);
}

function validate(link) {
  if (link?.version !== 1 || !privateAddress(link.address) || !/^[a-f0-9]{64}$/.test(link.token) ||
      typeof link.cert !== "string" || link.cert.length > 4096) throw Error("Invalid connection file.");
  const cert = new crypto.X509Certificate(link.cert);
  if (!cert.checkHost(SERVER) || !cert.verify(cert.publicKey) || Date.parse(cert.validTo) <= Date.now() ||
      cert.toString().trim() !== link.cert.trim()) throw Error("Invalid connection certificate.");
  return { version:1, address:link.address, cert:link.cert, token:link.token };
}

function listen(server, host, port) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.removeListener("error", reject);
      resolve(server.address().port);
    });
  });
}

function stop(server) {
  if (!server) return;
  server.close();
  server.closeAllConnections();
}

function fail(res, status) {
  if (res.headersSent) return res.destroy();
  res.writeHead(status, {"Content-Type":"application/json"});
  res.end(JSON.stringify({detail:status===503 ? "Main computer is unavailable. Check the local network." : "Access denied."}));
}

function allowed(req) {
  if (!["GET","POST","PATCH","PUT","DELETE"].includes(req.method) || !req.url.startsWith("/api/")) return false;
  const route = req.url.split("?")[0];
  if (route === "/api/reports/sales.csv") return req.method === "GET";
  return /^\/api\/[a-zA-Z0-9_/-]+$/.test(route) && !route.includes("//") &&
    !route.startsWith("/api/workstation/backup") &&
    (!route.startsWith("/api/setup") || (route === "/api/setup/status" && req.method==="GET"));
}

function forward(req, res, target) {
  const headers = {};
  for (const key of ["accept","authorization","content-type","content-length"]) {
    if (req.headers[key]) headers[key] = req.headers[key];
  }
  if (target.token) headers["x-pharmasys-device"] = target.token;
  const { token, ...opts } = target;
  const transport = token ? https : http;
  const outgoing = transport.request({...opts, headers, method:req.method, path:req.url, agent:false}, remote => {
    const responseHeaders = {};
    for (const key of ["content-type","content-length","content-disposition","cache-control"]) {
      if (remote.headers[key]) responseHeaders[key] = remote.headers[key];
    }
    if (remote.statusCode >= 300 && remote.statusCode < 400) {
      remote.resume();
      return fail(res, 403);
    }
    res.writeHead(remote.statusCode, responseHeaders);
    remote.on("error", () => res.destroy());
    remote.pipe(res);
  });
  outgoing.setTimeout(60000, () => outgoing.destroy());
  outgoing.on("error", () => fail(res,503));
  res.on("close", () => { if (!res.writableEnded) outgoing.destroy(); });
  req.pipe(outgoing);
}

function hostServer(identity, apiPort) {
  const expected = Buffer.from(identity.token);
  return https.createServer({key:identity.key, cert:identity.cert, minVersion:"TLSv1.2"}, (req,res) => {
    const provided = Buffer.from(req.headers["x-pharmasys-device"] || "");
    if (provided.length!==expected.length || !crypto.timingSafeEqual(provided,expected) || !allowed(req))
      return fail(res,403);
    forward(req,res,{hostname:"127.0.0.1",port:apiPort});
  });
}

function remoteTarget(link) {
  return { hostname:link.address, port:PORT, ca:link.cert, servername:SERVER, minVersion:"TLSv1.2",
    rejectUnauthorized:true, token:link.token };
}

function clientServer(link) {
  const target = remoteTarget(link);
  return http.createServer((req,res) => {
    if (req.headers.origin !== ORIGIN || req.headers.host !== "127.0.0.1:" + req.socket.localPort) return fail(res,403);
    res.setHeader("Access-Control-Allow-Origin",ORIGIN);
    res.setHeader("Access-Control-Allow-Headers","Authorization,Content-Type,Accept");
    res.setHeader("Access-Control-Allow-Methods","GET,POST,PUT,PATCH,DELETE,OPTIONS");
    if (req.method==="OPTIONS") { res.writeHead(204); return res.end(); }
    if (!allowed(req)) return fail(res,403);
    forward(req,res,target);
  });
}

function probe(link) {
  return new Promise((resolve,reject) => {
    const {token,...config} = remoteTarget(link);
    const request = https.get({...config, agent:false, path:"/api/health",headers:{"x-pharmasys-device":token}}, res=>{
      res.resume();
      if (res.statusCode === 200) resolve();
      else reject(Error("The main computer declined this link."));
    });
    request.setTimeout(5500,()=>request.destroy());
    request.once("error",reject);
  });
}

function stationLink({data, dialog, safeStorage, issueCertificate}) {
  let server = null, identity = null, problem = false;
  const hostFile = path.join(data,"station-host.bin");
  const clientFile = path.join(data,"station-client.bin");
  async function save(file,value) {
    const bytes = safeStorage.encryptString(JSON.stringify(value));
    await fs.writeFile(file+".tmp",bytes,{mode:0o600});
    await fs.rename(file+".tmp",file);
  }
  async function read(file) {
    return JSON.parse(safeStorage.decryptString(await fs.readFile(file)));
  }
  async function startHost(apiPort) {
    try {
      const stored = await read(hostFile);
      validate(stored);
      if (!addresses().includes(stored.address)) throw Error("Interface unavailable.");
      const listener = hostServer(stored,apiPort);
      await listen(listener,stored.address,PORT);
      identity = stored;
      server = listener;
      problem = false;
    } catch(e) { problem = e.code !== "ENOENT"; }
  }
  async function disable() {
    await fs.rm(hostFile,{force:true});
    stop(server);
    identity = null;
    server = null;
    problem = false;
  }
  async function share(address, apiPort) {
    if (!addresses().includes(address)) throw Error("Select an available local network address.");
    const choice = await dialog.showSaveDialog({title:"Save the connection file for a trusted workstation",
      defaultPath:"PharmaSys.pharmalink",filters:[{name:"PharmaSys connection",extensions:["pharmalink"]}]});
    if (choice.canceled) return false;
    if (!identity || identity.address !== address) {
      const certificate = await issueCertificate();
      const fresh = {version:1, address, ...certificate, token:crypto.randomBytes(32).toString("hex")};
      validate(fresh);
      const listener = hostServer(fresh,apiPort);
      await listen(listener,address,PORT);
      try { await save(hostFile,fresh); }
      catch (error) { stop(listener); throw error; }
      stop(server);
      identity = fresh;
      server = listener;
      problem = false;
    }
    await fs.writeFile(choice.filePath, JSON.stringify(validate(identity)), {mode:0o600});
    return true;
  }
  async function startClient() {
    let link;
    try { link = validate(await read(clientFile)); } catch { /* First use or new Windows profile. */ }
    while (true) {
      try {
        if (!link) {
          const choice = await dialog.showOpenDialog({title:"Select the connection file from your main computer",
            properties:["openFile"],filters:[{name:"PharmaSys connection",extensions:["pharmalink"]}]});
          if (choice.canceled) return null;
          const file = choice.filePaths[0];
          if ((await fs.stat(file)).size > 8192) throw Error("Invalid connection file.");
          link = validate(JSON.parse(await fs.readFile(file,"utf8")));
        }
        await probe(link);
        await save(clientFile,link);
        server = clientServer(link);
        const port = await listen(server,"127.0.0.1",0);
        identity = link;
        return port;
      } catch {
        const result = await dialog.showMessageBox({type:"warning",title:"PharmaSys",
          message:"Unable to connect to the main computer.",
          detail:"Check the connection file, network and main computer. No local database has been started.",
          buttons:["Retry","Choose another file","Exit"],cancelId:2});
        if (result.response===2) return null;
        if (result.response===1) link=null;
      }
    }
  }
  return { startHost, startClient, share, disable, stop:()=>stop(server),
    status:()=>({addresses:addresses(), activeAddress:identity?.address || "", networkError:problem}) };
}

module.exports = { stationLink, hostServer, clientServer, validate, listen, stop, probe };
