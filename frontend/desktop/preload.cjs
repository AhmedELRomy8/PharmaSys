"use strict";

const { contextBridge, ipcRenderer } = require("electron");

const desktopConfig = ipcRenderer.sendSync("pharmasys:desktop-config");
contextBridge.exposeInMainWorld("pharmasys", desktopConfig);
