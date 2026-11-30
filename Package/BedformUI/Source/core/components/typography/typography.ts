/**
 * Typography vocabulary shared by every framework's text components: the
 * Fluent UI 2 type ramp, the font roles and the preset names.
 *
 * @module @bedform/ui/core/components/typography/typography
 *
 * @file      typography.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MPL-2.0
 */

/**
 * A step of the type ramp. Each step sets a size and its line height, from
 * 10px (`100`) to 68px (`1000`), as in Fluent UI 2.
 *
 * @category Typography
 * @since 0.1.0
 */
export type OreTextSize =
  100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900 | 1000;

/**
 * The weight of text. SUSE is variable and draws every weight; Monocraft
 * draws `semibold` as bold and `medium` as regular. The label and display
 * faces have a single weight and never synthesize a bolder one.
 *
 * @category Typography
 * @since 0.1.0
 */
export type OreTextWeight = "regular" | "medium" | "semibold" | "bold";

/**
 * A font role. `prose` is SUSE for running and long-form text, `label` is
 * Minecraft Regular for control labels, `display` is Cinnangles Ten for titles,
 * and `monospace` is Monocraft for code.
 *
 * @category Typography
 * @since 0.1.0
 */
export type OreTextFont = "prose" | "label" | "display" | "monospace";

/**
 * Horizontal alignment of text, relative to the writing direction.
 *
 * @category Typography
 * @since 0.1.0
 */
export type OreTextAlign = "start" | "center" | "end" | "justify";

/**
 * A typography preset, named after Fluent UI 2's text components. Titles and
 * display text use the display font; every other preset uses prose.
 *
 * @category Typography
 * @since 0.1.0
 */
export type OreTextVariant =
  | "caption2"
  | "caption2-strong"
  | "caption1"
  | "caption1-strong"
  | "caption1-stronger"
  | "body1"
  | "body1-strong"
  | "body1-stronger"
  | "body2"
  | "subtitle2"
  | "subtitle2-stronger"
  | "subtitle1"
  | "title3"
  | "title2"
  | "title1"
  | "large-title"
  | "display";
