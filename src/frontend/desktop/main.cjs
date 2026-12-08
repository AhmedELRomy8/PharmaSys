"use strict";

const { app, BrowserWindow, dialog, ipcMain, Menu, protocol, screen } = require("electron");
const { spawn, execFile } = require("node:child_process");
const { promisify } = require("node:util");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const nodeNet = require("node:net");
const path = require("node:path");

const APP_ORIGIN = "app://pharmasys";
app.setPath("userData", process.env.PHARMASYS_DATA_DIR || path.join(app.getPath("appData"), "PharmaSys"));
const singleInstance = app.requestSingleInstanceLock();
let backendProcess = null;
let apiBaseUrl = "";
const runFile = promisify(execFile);
let clockRegistered = false;
let backupError = "";
const stationHelper = () => path.join(process.resourcesPath, "StationSetup.exe");

app.on("second-instance", () => {
  const window = BrowserWindow.getAllWindows()[0];
  if (window?.isMinimized()) window.restore();
  window?.focus();
});

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

if (!singleInstance) {
  app.quit();
} else {
  app.whenReady().then(startApplication).catch((error) => {
    dialog.showErrorBox("PharmaSys could not start", error instanceof Error ? error.message : "The local pharmacy service could not start.");
    app.quit();
  });
}

app.on("before-quit", () => backendProcess?.kill());
app.on("window-all-closed", () => app.quit());

async function startApplication() {
  if (app.isPackaged) {
    try { await runFile(stationHelper(), ["verify"], {windowsHide:true}); }
    catch { throw new Error("Run PharmaSys Setup with the license issued for this Windows device. شغّل المثبّت بملف تفعيل الجهاز."); }
  }
  function contents(event) {
    if (event.senderFrame !== event.sender.mainFrame || !event.senderFrame.url.startsWith(APP_ORIGIN + "/"))
      throw new Error("Unexpected print request.");
    return event.sender;
  }
  ipcMain.handle("pharmasys:printers", async event =>
    (await contents(event).getPrintersAsync()).map(({name,displayName}) => ({name,displayName})));
  async function requireManager(event, token) {
    contents(event);
    const r = await fetch(apiBaseUrl + "/auth/me", {headers:{Authorization:"Bearer " + token}});
    const account = r.ok ? await r.json() : null;
    if (account?.role !== "ADMIN" || !account.permissions.includes("settings")) throw new Error("Admin access required.");
  }
  ipcMain.handle("pharmasys:backup-status", async (event, token) => {
    await requireManager(event,token);
    if (!app.isPackaged) return null;
    const policy = JSON.parse(await fs.readFile(path.join(process.resourcesPath,"workstation.json"),"utf8"));
    const state = await fs.readFile(path.join(app.getPath("userData"),"backup-status.json"),"utf8")
      .then(JSON.parse).catch(()=>({}));
    return {mode:policy.mode,folder:policy.folder,hours:policy.hours,days:policy.days,scheduled:clockRegistered,
      location:state.location || "", error:state.error || backupError};
  });
  ipcMain.handle("pharmasys:recover", async (event,token) => {
    await requireManager(event,token);
    if (app.isPackaged) await runFile(stationHelper(), ["restore"], {windowsHide:true});
  });
  ipcMain.handle("pharmasys:print", async (event, {deviceName,width,height,automatic}) => {
    const page=contents(event);
    if (![40,50,58,60,80,210].includes(width) || !Number.isFinite(height) || height < 20 || height > 5000)
      throw new Error("Invalid paper size.");
    if (deviceName && !(await page.getPrintersAsync()).some(p => p.name===deviceName))
      throw new Error("Selected printer is unavailable. Check Settings.");
    await new Promise((resolve,reject) => page.print({silent:Boolean(deviceName) || automatic === true,deviceName,
      margins:{marginType:"none"},printBackground:true,
      pageSize:{width:width*1000,height:Math.ceil(height*1000)}},(ok,reason)=>ok?resolve():reject(new Error(reason))));
  });
  protocol.handle("app", serveApplicationFile);
  const port = await reserveLocalPort();
  apiBaseUrl = `http://127.0.0.1:${port}/api`;
  ipcMain.on("pharmasys:desktop-config", (event) => {
    event.returnValue = { apiBaseUrl, isDesktop: true };
  });
  await startBackend(port);
  await createMainWindow();
  if (app.isPackaged) {
    const data = app.getPath("userData");
    const check = () => runFile(stationHelper(), ["backup",data], {windowsHide:true})
      .then(()=>{backupError="";}).catch(()=>{backupError="Scheduled backup failed. Check the backup destination.";});
    // The native worker exits immediately when a backup is not due.
    const start = setTimeout(()=>void check(),15000);
    start.unref();
    runFile(stationHelper(), ["schedule",data], {windowsHide:true}).then(()=>{clockRegistered=true;})
      .catch(()=>{const fallback=setInterval(()=>void check(),3600000);fallback.unref();});
  }
}

async function reserveLocalPort() {
  const server = nodeNet.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  if (!address || typeof address === "string") throw new Error("Could not reserve a local API port.");
  return address.port;
}

async function startBackend(port) {
  const dataDirectory = app.getPath("userData");
  await fs.mkdir(dataDirectory, { recursive: true });
  const databasePath = path.join(dataDirectory, "pharmasys.db").replace(/\\/g, "/");
  const databaseUrl = `sqlite+aiosqlite:///${databasePath}`;
  const secretPath = path.join(dataDirectory, "secret.key");
  let secretKey;
  try {
    secretKey = await fs.readFile(secretPath, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    secretKey = crypto.randomBytes(48).toString("base64url");
    await fs.writeFile(secretPath, secretKey, { mode: 0o600 });
  }

  const executable = app.isPackaged
    ? path.join(process.resourcesPath, "backend", "PharmaSysBackend.exe")
    : path.join(__dirname, "..", "..", "backend", "dist", "PharmaSysBackend", "PharmaSysBackend.exe");
  backendProcess = spawn(executable, [], {
    windowsHide: true,
    stdio: ["ignore", "ignore", "pipe"],
    env: {
      ...process.env,
      PHARMASYS_DATABASE_URL: databaseUrl,
      PHARMASYS_SECRET_KEY: secretKey,
      PHARMASYS_CORS_ORIGINS: APP_ORIGIN,
      PHARMASYS_HOST: "127.0.0.1",
      PHARMASYS_PORT: String(port),
      PHARMASYS_SEED_DEMO_DATA: "false",
      PHARMASYS_PRELOAD_INVENTORY: "true",
      PHARMASYS_ALLOW_INITIAL_ADMIN_SETUP: "true",
      PHARMASYS_ALLOW_LOCAL_BACKUP: "true",
    },
  });

  let startupError = "";
  let backendSpawnError = null;
  backendProcess.stderr.on("data", (chunk) => {
    startupError = (startupError + chunk.toString()).slice(-1600);
  });
  backendProcess.on("error", (error) => {
    backendSpawnError = error;
    startupError = error.message;
  });

  const startedAt = Date.now();
  while (Date.now() - startedAt < 30000) {
    if (backendSpawnError) {
      throw new Error(`The local API could not be launched. ${startupError}`);
    }
    if (backendProcess.exitCode !== null) {
      throw new Error(`The local API stopped during startup. ${startupError}`);
    }
    try {
      const response = await fetch(`${apiBaseUrl}/health`);
      if (response.ok) return;
    } catch {
      // The local API may need a few seconds to create its database and start.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  backendProcess.kill();
  throw new Error(`The local API did not become ready within 30 seconds. ${startupError}`);
}

async function createMainWindow() {
  Menu.setApplicationMenu(null);
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workAreaSize;
  const window = new BrowserWindow({
    width: Math.min(1440, area.width),
    height: Math.min(960, area.height),
    minWidth: Math.min(960, area.width),
    minHeight: Math.min(600, area.height),
    show: false,
    backgroundColor: "#f6f8f8",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(`${APP_ORIGIN}/`)) event.preventDefault();
  });
  window.once("ready-to-show", () => window.show());
  await window.loadURL(`${APP_ORIGIN}/`);
}

async function serveApplicationFile(request) {
  if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url).pathname);
  } catch {
    return new Response("Bad request", { status: 400 });
  }

  const appDirectory = path.join(app.getAppPath(), "dist");
  let filePath = path.resolve(appDirectory, `.${pathname || "/index.html"}`);
  const relativePath = path.relative(appDirectory, filePath);
  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    return new Response("Not found", { status: 404 });
  }

  try {
    const stats = await fs.stat(filePath);
    if (stats.isDirectory()) filePath = path.join(filePath, "index.html");
  } catch {
    if (!path.extname(filePath)) filePath = path.join(appDirectory, "index.html");
  }

  try {
    const content = await fs.readFile(filePath);
    const headers = { "Content-Type": contentType(filePath), "X-Content-Type-Options": "nosniff" };
    if (path.basename(filePath).toLowerCase() === "index.html") {
      headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' http://127.0.0.1:*; object-src 'none'; base-uri 'self'; frame-ancestors 'none'";
    }
    return new Response(content, { headers });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

function contentType(filePath) {
  const types = {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".ico": "image/x-icon",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
  };
  return types[path.extname(filePath).toLowerCase()] || "application/octet-stream";
}
