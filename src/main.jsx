import { createRoot } from "react-dom/client";
import { initI18n } from "./i18n/index.js";
import "./styles.css";

// The language file has to be loaded before the app modules run: they translate constants while loading.
initI18n()
  .then(() => import("./App.jsx"))
  .then(({ App }) => createRoot(document.getElementById("root")).render(<App />));
