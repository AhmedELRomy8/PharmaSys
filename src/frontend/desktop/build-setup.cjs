"use strict";
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const source = path.join(__dirname, "setup");
const destination = path.join(__dirname, "..", "build");
fs.mkdirSync(destination, { recursive: true });
// Installed-app OAuth configuration only. Never package tokens or an arbitrary credential file.
const googleSource = process.env.PHARMASYS_GOOGLE_DESKTOP_JSON;
const googleTarget = path.join(destination, "drive-desktop.json");
let config = {};
if (googleSource) {
  const { installed } = JSON.parse(fs.readFileSync(googleSource, "utf8").replace(/^\uFEFF/, ""));
  if (!installed || !/^[\w-]+\.apps\.googleusercontent\.com$/.test(installed.client_id) ||
      typeof installed.client_secret !== "string" || !installed.client_secret) {
    throw Error("A Google Desktop OAuth client is required.");
  }
  config = {installed:{client_id:installed.client_id,client_secret:installed.client_secret}};
}
fs.writeFileSync(googleTarget, JSON.stringify(config));
const compiler = path.join(process.env.SystemRoot, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
execFileSync(compiler, [
  "/nologo", "/optimize+", "/target:winexe", "/platform:x64", "/codepage:65001",
  "/reference:System.Security.dll", "/reference:System.Web.Extensions.dll",
  "/reference:System.Windows.Forms.dll", "/reference:System.Drawing.dll",
  "/resource:" + (process.argv[2] ? path.resolve(process.argv[2]) : path.join(source,"publisher.xml")) + ",publisher.xml",
  "/win32icon:" + path.join(__dirname, "assets", "pharmasys.ico"),
  "/out:" + path.join(destination,"StationSetup.exe"),
  "/reference:Microsoft.CSharp.dll",
  path.join(source,"StationSetup.cs"), path.join(source,"StationBackup.cs"), path.join(source,"BackupSchedule.cs"), path.join(source,"DriveSetup.cs"),
], { stdio:"inherit" });
