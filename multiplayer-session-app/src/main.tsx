import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";

import { trackOnce } from "./services/analytics";
window.addEventListener("error", () => trackOnce("app-error"));
window.addEventListener("unhandledrejection", () => trackOnce("app-error"));

ReactDOM.createRoot(document.getElementById("app") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
