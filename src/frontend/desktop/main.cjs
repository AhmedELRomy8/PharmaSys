"use strict";

const { app, BrowserWindow, dialog, ipcMain, Menu, protocol, screen, safeStorage, shell } = require("electron");
const { spawn, execFile } = require("node:child_process");
const { promisify } = require("node:util");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const nodeNet = require("node:net");
const path = require("node:path");

const { installTray, showWorkspace } = require("./tray.cjs");
const { stationLink } = require("./station-link.cjs");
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
  showWorkspace(window);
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
  const data = app.getPath("userData");
  const policy = app.isPackaged ?
    JSON.parse(await fs.readFile(path.join(process.resourcesPath,"workstation.json"),"utf8")) : {};
  const station = policy.station || "standalone";
  const worker = path.join(process.resourcesPath,"backend","PharmaSysBackend.exe");
  const network = stationLink({data, dialog, safeStorage, issueCertificate: async () => {
    const result = await runFile(worker,["--station-certificate"],{windowsHide:true});
    return JSON.parse(result.stdout);
  }});
  app.once("before-quit", () => network.stop());
  const port = station === "client" ? await network.startClient() : await reserveLocalPort();
  if (!port) return app.quit();
  apiBaseUrl = "http://127.0.0.1:" + port + "/api";
  const bundledDrive = app.isPackaged && await fs.readFile(path.join(process.resourcesPath, "drive-desktop.json"), "utf8")
    .then(raw=>!!JSON.parse(raw).installed?.client_id).catch(()=>false);
  const accessFile = path.join(data,"drive-access.bin");
  let activeBackup = false;
  async function runBackup(force) {
    if (activeBackup) return "busy";
    activeBackup = true;
    try {
      await runFile(stationHelper(),[force?"backup-now":"backup",data],{windowsHide:true});
      backupError="";
      return "checked";
    } catch (e) {
      if (e.code === 2) return "busy";
      backupError="The backup could not be completed.";
      return "failed";
    } finally { activeBackup = false; }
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
    const r = await fetch(apiBaseUrl + "/auth/me", {headers:{Origin:APP_ORIGIN,Authorization:"Bearer " + token}});
    const account = r.ok ? await r.json() : null;
    if (account?.role !== "ADMIN" || !account.permissions.includes("settings")) throw new Error("Admin access required.");
  }
  ipcMain.handle("pharmasys:backup-status", async (event, token) => {
    await requireManager(event,token);
    if (!app.isPackaged) return null;
    const connection = {station,...network.status()};
    if (station==="client") return connection;
    const state = await fs.readFile(path.join(data,"backup-status.json"),"utf8")
      .then(JSON.parse).catch(()=>({}));
    const access = policy.mode === "drive" ? await fs.stat(accessFile).catch(()=>null) : null;
    const currentUpload = access && Date.parse(state.driveUploaded) >= access.mtimeMs;
    return {...connection, mode:policy.mode,folder:policy.folder,hours:policy.hours,days:policy.days,
      scheduled:clockRegistered,provider:policy.provider || "",offlineFolder:policy.offlineFolder || "",
      offlineLocation:state.offlineLocation || "",lastOffline:state.lastOffline || "",
      bundledDrive,driveConnected:!!access,driveCode:access ? state.driveCode || 0 : 11,
      driveUploaded:currentUpload ? state.driveUploaded : "",
      location:policy.mode==="drive" && !currentUpload ? "" : state.location || "",
      error:state.error || (state.driveCode ? "" : backupError)};
  });
  let stationBusy = false;
  ipcMain.handle("pharmasys:station-action", async (event, token, action, address) => {
    await requireManager(event,token);
    if (!app.isPackaged || station==="client") throw Error("Use the main computer.");
    if (stationBusy) return "busy";
    stationBusy=true;
    try {
      if (station==="host" && action==="share") {
        return await network.share(address,port) ? "shared" : "cancelled";
      }
      if (station==="host" && action==="stop") {
        await network.disable();
        return "stopped";
      }
      if (action==="now") return await runBackup(true);
      if (policy.mode!=="drive") throw Error("Google Drive is disabled.");
      if (action==="console") {
        await shell.openExternal("https://console.cloud.google.com/apis/library/drive.googleapis.com");
        return "opened";
      }
      if (action==="disconnect") {
        await fs.rm(accessFile,{force:true});
        return "disconnected";
      }
      if (action==="connect" || action==="renew" || action==="import") {
        let source = action==="connect" && bundledDrive ? "bundled" : "-";
        if (action==="import" || (action==="connect" && !bundledDrive)) {
          const choice=await dialog.showOpenDialog({title:"Select Google OAuth credentials for a Desktop app",
            properties:["openFile"],filters:[{name:"Google OAuth client",extensions:["json"]}]});
          if (choice.canceled) return "cancelled";
          source=choice.filePaths[0];
        }
        try {
          await runFile(worker,["--drive","connect",data,source],{windowsHide:true,timeout:340000});
        } catch (error) {
          return ({10:"invalid",11:"auth",12:"expired",15:"offline"})[error.code] || "failed";
        }
        return await runBackup(true);
      }
      throw Error("Unknown action.");
    } finally { stationBusy=false; }
  });
  ipcMain.handle("pharmasys:recover", async (event,token) => {
    await requireManager(event,token);
    if (app.isPackaged && station!=="client") await runFile(stationHelper(), ["restore"], {windowsHide:true});
  });
  ipcMain.handle("pharmasys:print", async (event, {deviceName,width,height,automatic,kind}) => {
    const page=contents(event);
    if (![40,50,58,60,80,210].includes(width) || !Number.isFinite(height) || height < 20 || height > 5000)
      throw new Error("Invalid paper size.");
    if (deviceName && !(await page.getPrintersAsync()).some(p => p.name===deviceName))
      throw new Error("Selected printer is unavailable. Check Settings.");
    await new Promise((resolve,reject) => page.print({silent:Boolean(deviceName) || automatic === true,deviceName,
      margins:{marginType:"none"},printBackground:true,color:kind!=="receipt" && kind!=="label",
      pageSize:{width:width*1000,height:Math.ceil(height*1000)}},(ok,reason)=>ok?resolve():reject(new Error(reason))));
  });
  protocol.handle("app", serveApplicationFile);
  ipcMain.on("pharmasys:desktop-config", (event) => {
    event.returnValue = { apiBaseUrl, isDesktop: true, station };
  });
  if (station!=="client") await startBackend(port);
  if (station==="host") await network.startHost(port);
  await createMainWindow();
  if (app.isPackaged && station!=="client") {
    const check = () => runBackup(false);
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
    backgroundColor: "#121420",
    ...(!app.isPackaged && { icon: path.join(__dirname, "assets", "pharmasys.ico") }),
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
  if (process.platform === "win32") {
    const icon = app.isPackaged ? path.join(process.resourcesPath, "pharmasys.ico")
      : path.join(__dirname, "assets", "pharmasys.ico");
    installTray(require("electron"), window, icon);
  }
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
