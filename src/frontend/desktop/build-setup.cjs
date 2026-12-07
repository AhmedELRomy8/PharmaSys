"use strict";
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const source = path.join(__dirname, "setup");
const destination = path.join(__dirname, "..", "build");
fs.mkdirSync(destination, { recursive: true });
const compiler = path.join(process.env.SystemRoot, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
execFileSync(compiler, [
  "/nologo", "/optimize+", "/target:winexe", "/platform:x64", "/codepage:65001",
  "/reference:System.Security.dll", "/reference:System.Web.Extensions.dll",
  "/reference:System.Windows.Forms.dll", "/reference:System.Drawing.dll",
  "/resource:" + (process.argv[2] ? path.resolve(process.argv[2]) : path.join(source,"publisher.xml")) + ",publisher.xml",
  "/out:" + path.join(destination,"StationSetup.exe"),
  "/reference:Microsoft.CSharp.dll",
  path.join(source,"StationSetup.cs"), path.join(source,"StationBackup.cs"), path.join(source,"BackupSchedule.cs"),
], { stdio:"inherit" });
