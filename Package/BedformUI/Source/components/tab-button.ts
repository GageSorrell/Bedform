/**
 * React binding for a selectable tab in an Ore UI tab list.
 *
 * @module @bedform/ui/components/tab-button
 *
 * @file      tab-button.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MPL-2.0
 */

import "../core/styles.css";
import "../core/components/button/press-input.js";
import "../core/components/tab-button/tab-button.js";
import React from "react";

/**
 * Native button attributes with Ore UI palette, selection, and variant options.
 *
 * @category Model
 * @since 0.1.0
 */
export type TabButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  palette?: "default" | "toggle";
  selected?: boolean;
  variant?: string;
};

/**
 * Renders a native button with tab semantics and Ore UI styling.
 *
 * @category Components
 * @since 0.1.0
 */
export const TabButton = React.forwardRef<HTMLButtonElement, TabButtonProps>(
  function TabButton({ palette, selected, variant, className, ...props }, ref) {
    return React.createElement("button", {
      ...props,
      "aria-selected": selected,
      className: className ? `ore-tab-button ${className}` : "ore-tab-button",
      "data-palette": palette,
      "data-variant": variant,
      ref,
      role: "tab",
    });
  },
);
