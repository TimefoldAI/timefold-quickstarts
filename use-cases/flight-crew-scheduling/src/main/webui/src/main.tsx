import "@timefoldai/viz-react/styles.css";
import "./index.css";

import { applyPreferredColorScheme } from "@timefoldai/viz-platform";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App.tsx";

applyPreferredColorScheme();

createRoot(document.getElementById("root")!).render(
    <StrictMode>
        <App />
    </StrictMode>,
);
