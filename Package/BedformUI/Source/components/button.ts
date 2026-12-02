/**
 * React binding for a native button with Ore UI colors and loading feedback.
 *
 * @module @bedform/ui/components/button
 *
 * @file      button.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MPL-2.0
 */

import "../core/styles.css";
import "../core/components/button/press-input.js";
import React from "react";

/**
 * Native button attributes with Ore UI color, loading, and variant options.
 *
 * @category Model
 * @since 0.1.0
 */
export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  color?: string;
  loading?: boolean;
  variant?: string;
};

/**
 * Renders a native button that is disabled while loading.
 *
 * @category Components
 * @since 0.1.0
 */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    { color, loading, variant, children, className, ...props },
    ref,
  ): React.ReactElement {
    return React.createElement(
      "button",
      {
        ...props,
        "aria-busy": loading || undefined,
        "data-color": color,
        "data-loading": loading ? "" : undefined,
        "data-variant": variant,
        className: className ? `ore-button ${className}` : "ore-button",
        disabled: props.disabled || loading,
        ref,
      },
      children,
    );
  },
);
