/**
 * Tracks non-activating input so button styles can filter the native active state.
 *
 * @module @bedform/ui/core/components/button/press-input
 *
 * @file      press-input.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MPL-2.0
 */

const SuppressPress = "data-ore-suppress-press";

if (typeof document !== "undefined") {
  // Keep the input until the next activation attempt. Opening a native
  // context menu can consume the pointer release.
  document.addEventListener("pointerdown", (event) => {
    document.documentElement.toggleAttribute(SuppressPress, event.button !== 0);
  }, true);
  document.addEventListener("contextmenu", () => {
    document.documentElement.setAttribute(SuppressPress, "");
  }, true);
  document.addEventListener("keydown", (event) => {
    if (event.key === " " || event.key === "Enter") {
      document.documentElement.removeAttribute(SuppressPress);
    }
  }, true);
}
