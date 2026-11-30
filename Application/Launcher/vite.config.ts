/**
 * Vite configuration for the launcher frontend, served to Tauri in development and bundled into
 * `Distribution` for release builds.
 *
 * @module @bedform/application/vite.config
 *
 * @file      vite.config.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
    build: {
        emptyOutDir: true,
        outDir: "Distribution",
        target: "es2022"
    },
    clearScreen: false,
    plugins: [ react() ],
    server: {
        port: 5_173,
        strictPort: true,
        watch: { ignored: [ "**/Host/**", "**/Native/**", "**/Intermediate/**" ] }
    }
});
