"use strict";

function showWorkspace(window) {
  if (!window || window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

function installTray({ app, Menu, Tray, ipcMain }, window, icon) {
  const tray = new Tray(icon);
  let quitting = false;
  let language;
  const show = () => showWorkspace(window);
  const quit = () => app.quit();
  const beforeQuit = () => {
    quitting = true;
  };

  function setLanguage(next) {
    if (next === language) return;
    language = next;
    const ar = language === "ar";
    tray.setToolTip(
      ar
        ? "PharmaSys · افتح البرنامج أو اضغط بالزر اليمين للخروج"
        : "PharmaSys · Click to open, right-click to quit",
    );
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: ar ? "فتح PharmaSys" : "Open PharmaSys", click: show },
        { type: "separator" },
        { label: ar ? "خروج نهائي" : "Quit PharmaSys", click: quit },
      ]),
    );
  }
  function updateLanguage(event, next) {
    if (
      event.sender === window.webContents &&
      event.senderFrame === window.webContents.mainFrame &&
      (next === "ar" || next === "en")
    )
      setLanguage(next);
  }

  setLanguage(app.getLocale().startsWith("ar") ? "ar" : "en");
  tray.on("click", show);
  tray.on("double-click", show);
  ipcMain.on("pharmasys:tray-language", updateLanguage);
  app.on("before-quit", beforeQuit);
  window.on("session-end", beforeQuit);
  window.on("close", (event) => {
    if (quitting || tray.isDestroyed()) return;
    event.preventDefault();
    window.hide();
  });
  window.once("closed", () => {
    ipcMain.removeListener("pharmasys:tray-language", updateLanguage);
    app.removeListener("before-quit", beforeQuit);
    if (!tray.isDestroyed()) tray.destroy();
  });
  return tray;
}

module.exports = { installTray, showWorkspace };
