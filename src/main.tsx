import React from "react";
import ReactDOM from "react-dom/client";
// Debe evaluarse antes que App: instala el backend demo con ?demo=1.
import "./dev/demo/boot";
import App from "./App";
import { dismissSplash } from "./lib/splash";
import { applyStoredTheme } from "./lib/theme";

applyStoredTheme();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

dismissSplash();
