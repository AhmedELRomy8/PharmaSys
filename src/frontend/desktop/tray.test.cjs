"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { installTray, showWorkspace } = require("./tray.cjs");

test("Close hides, left click and relaunch restore, and Quit releases the window and tray", () => {
  class Tray extends EventEmitter {
    setToolTip(value) { this.tip = value; }
    setContextMenu(value) { this.menu = value; }
    isDestroyed() { return !!this.destroyed; }
    destroy() { this.destroyed = true; }
  }
  const ipcMain = new EventEmitter();
  const app = new EventEmitter();
  const win = new EventEmitter();
  const Menu = { buildFromTemplate: (items) => items };
  const contents = { mainFrame: {} };
  Object.assign(win, {
    webContents: contents,
    visible: true,
    minimized: false,
    hide() { this.visible = false; },
    isDestroyed() { return !!this.destroyed; },
    isMinimized() { return this.minimized; },
    restore() { this.minimized = false; },
    show() { this.visible = true; },
    focus() { this.focused = true; },
    close() {
      let prevented = false;
      this.emit("close", { preventDefault: () => { prevented = true; } });
      if (!prevented) { this.destroyed = true; this.emit("closed"); }
    },
  });
  app.getLocale = () => "en";
  app.quit = () => { app.emit("before-quit"); win.close(); };
  const tray = installTray({ app, Tray, Menu, ipcMain }, win, "icon");
  assert.equal(tray.menu.at(-1).label, "Quit PharmaSys");
  ipcMain.emit("pharmasys:tray-language", { sender: contents, senderFrame: contents.mainFrame }, "ar");
  assert.equal(tray.menu.at(-1).label, "خروج نهائي");
  win.close();
  assert.equal(win.visible, false);
  assert.equal(win.isDestroyed(), false);
  tray.emit("click");
  assert.ok(win.visible && win.focused);
  win.close();
  tray.menu[0].click();
  assert.ok(win.visible);
  win.close();
  win.minimized = true;
  showWorkspace(win);
  assert.ok(win.visible && !win.minimized);
  win.close();
  tray.menu.at(-1).click();
  assert.ok(tray.isDestroyed() && win.isDestroyed());
  assert.equal(ipcMain.listenerCount("pharmasys:tray-language"), 0);
});
