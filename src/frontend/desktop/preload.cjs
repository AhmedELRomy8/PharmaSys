"use strict";

const { contextBridge, ipcRenderer } = require("electron");

const desktopConfig = ipcRenderer.sendSync("pharmasys:desktop-config");
contextBridge.exposeInMainWorld("pharmasys", { ...desktopConfig,
  printers: () => ipcRenderer.invoke("pharmasys:printers"),
  backupStatus: token => ipcRenderer.invoke("pharmasys:backup-status",token),
  stationAction: (token,action,address) => ipcRenderer.invoke("pharmasys:station-action",token,action,address),
  recover: token => ipcRenderer.invoke("pharmasys:recover",token),
  print: (options) => ipcRenderer.invoke("pharmasys:print", options),
});
