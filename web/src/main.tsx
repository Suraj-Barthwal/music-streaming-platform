import "@fontsource-variable/manrope";
import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { warmAudio } from "./lib/warmAudio";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
import "./no-select.css";

import "./store/theme";
import "./themes.css";

warmAudio();
