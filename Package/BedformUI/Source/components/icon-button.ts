/**
 * React binding for the Ore UI button used for icon actions.
 *
 * @module @bedform/ui/components/icon-button
 *
 * @file      icon-button.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MPL-2.0
 */

import "../core/styles.css";
import "../core/components/button/press-input.js";
import React from "react";

/**
 * Native button attributes for an icon action.
 *
 * @category Model
 * @since 0.1.0
 */
export type IconButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement>;

/**
 * Renders a native button with the Ore UI icon button style.
 *
 * @category Components
 * @since 0.1.0
 */
export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton({ children, ...props }, ref) {
    return React.createElement(
      "button",
      {
        ...props,
        className: props.className
          ? `ore-icon-button ${props.className}`
          : "ore-icon-button",
        ref,
      },
      children,
    );
  },
);
