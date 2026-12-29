import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import "./index.css";

// Automatically recover once if an open tab tries to load a deleted chunk after a new deploy
window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  const reloadKey = "fitpath.chunk_reload_attempted";
  try {
    if (!window.sessionStorage.getItem(reloadKey)) {
      window.sessionStorage.setItem(reloadKey, "1");
      window.location.reload();
    }
  } catch {
    window.location.reload();
  }
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
