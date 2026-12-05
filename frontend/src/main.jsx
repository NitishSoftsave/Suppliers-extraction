import React from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import App from "./App.jsx";
import "./styles/tokens.css";
import "./styles/app.css";

// Apply the saved (or OS) theme before the first paint so there is no light/dark flash.
try {
  const saved = localStorage.getItem("sf.theme");
  const dark = saved ? saved === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
} catch { /* keep default */ }

createRoot(document.getElementById("root")).render(<App />);
