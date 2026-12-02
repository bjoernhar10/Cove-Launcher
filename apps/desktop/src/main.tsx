import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { language } from "./i18n/index.ts";
import { detectPlatform } from "./lib/env.ts";
import { applyAppearance, usePreferences } from "./stores/preferences.ts";
import "./styles/global.css";

// Apply the persisted look and accent before the first paint to avoid a flash.
applyAppearance(usePreferences.getState());
document.documentElement.lang = language();
// macOS gets its own conventions (system font, native scroll bars, vibrancy behind the sidebar).
document.documentElement.dataset.platform = detectPlatform();

const root = document.getElementById("root");
if (!root) throw new Error("#root element missing");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
