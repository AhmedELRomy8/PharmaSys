"use strict";

const { contextBridge, ipcRenderer } = require("electron");

const desktopConfig = ipcRenderer.sendSync("pharmasys:desktop-config");
contextBridge.exposeInMainWorld("pharmasys", { ...desktopConfig,
  printers: () => ipcRenderer.invoke("pharmasys:printers"),
  print: (options) => ipcRenderer.invoke("pharmasys:print", options),
});
