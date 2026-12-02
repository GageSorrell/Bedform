/**
 * The React binding of the launch button, the large green call to action
 * that starts a game or a world, labelled in Cinnangles Ten by default.
 *
 * @module @bedform/ui/components/launch-button
 *
 * @file      launch-button.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MPL-2.0
 */

import "../core/styles.css";
import "../core/components/button/press-input.js";
import React from "react";
import type { OreLaunchButtonElement } from "../core/components/launch-button/launch-button.js";

/**
 * Props of `LaunchButton`: every attribute of a native button. Set the label
 * font with the `--ore-launch-button-font-family` CSS variable, which is
 * Cinnangles Ten unless overridden.
 *
 * @category Components
 * @since 0.1.0
 */
export type LaunchButtonProps = React.ButtonHTMLAttributes<OreLaunchButtonElement>;

/**
 * A large green button with stepped pixel corners, a bevel and a hard drop
 * shadow, whose face sinks into the shadow while it is pressed. The label is
 * upper-cased Cinnangles Ten by default. It renders a native button, so it
 * keeps native form, focus and disabled behavior, and forwards its ref to that
 * button.
 *
 * @category Components
 * @since 0.1.0
 */
export const LaunchButton = React.forwardRef<OreLaunchButtonElement, LaunchButtonProps>(
  function LaunchButton({ children, className, ...props }, ref): React.ReactElement {
    return React.createElement(
      "button",
      {
        ...props,
        className: className ? `ore-launch-button ${className}` : "ore-launch-button",
        ref,
      },
      children,
    );
  },
);
