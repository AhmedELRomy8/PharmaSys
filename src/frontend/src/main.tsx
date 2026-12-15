import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "@fontsource-variable/noto-sans-arabic/wght.css";
import "./styles.css";
import "./station.css";
import "./workspace.css";
import "./operations.css";
import "./inventory.css";
import "./settings.css";
import "./reports.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
