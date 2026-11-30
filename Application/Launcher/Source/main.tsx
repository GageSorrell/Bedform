/**
 * Frontend entry point: mounts the launcher into the host webview.
 *
 * @module @bedform/application/main
 *
 * @file      main.tsx
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import "./Style.css";
import { App } from "./App.tsx";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

const container = document.getElementById("root");
if (container === null)
{
    throw new Error("The launcher page has no #root element.");
}

createRoot(container).render(
    <StrictMode>
        <App />
    </StrictMode>
);
