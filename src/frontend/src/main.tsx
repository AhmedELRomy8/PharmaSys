import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { subscribePrefs } from "./preferences";
import "./styles.css";
import "./station.css";
import "./workspace.css";
import "./operations.css";
import "./inventory.css";
import "./settings.css";
import "./reports.css";
import "./pos.css";

function updateThemeColor() {
  document.querySelector('meta[name="theme-color"]')?.setAttribute(
    "content", getComputedStyle(document.documentElement).backgroundColor,
  );
}
updateThemeColor();
subscribePrefs(updateThemeColor);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
