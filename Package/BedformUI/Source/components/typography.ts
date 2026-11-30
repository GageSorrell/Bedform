/**
 * React typography components: `Text`, the Fluent UI 2 presets from `Caption2`
 * to `Display`, and `Body`, a container for long-form prose.
 *
 * @module @bedform/ui/components/typography
 *
 * @file      typography.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MPL-2.0
 */

import "../core/styles.css";
import React from "react";

import type {
  OreTextAlign,
  OreTextFont,
  OreTextSize,
  OreTextVariant,
  OreTextWeight,
} from "../core/components/typography/typography.js";

/**
 * An element that `Text` and its presets can render as. They render a `span`
 * unless told otherwise.
 *
 * @category Typography
 * @since 0.1.0
 */
export type TextElement =
  | "b"
  | "code"
  | "div"
  | "em"
  | "h1"
  | "h2"
  | "h3"
  | "h4"
  | "h5"
  | "h6"
  | "i"
  | "label"
  | "p"
  | "pre"
  | "span"
  | "strong";

/**
 * Properties of `Text`. Its element is `as`, a `span` by default. `size` picks
 * a step of the type ramp, 300 (14px) by default, and `weight` and `font` its
 * weight and font role; prose is the default font. `italic`, `underline` and
 * `strikethrough` style it. `block` makes it a block, `wrap: false` keeps it on
 * one line, and `truncate` ends overflowing text with an ellipsis, which needs
 * `wrap: false` and usually `block`. `align` aligns it within its block.
 *
 * @category Typography
 * @since 0.1.0
 */
export interface TextProps extends React.HTMLAttributes<HTMLElement> {
  align?: OreTextAlign;
  as?: TextElement;
  block?: boolean;
  font?: OreTextFont;
  htmlFor?: string;
  italic?: boolean;
  size?: OreTextSize;
  strikethrough?: boolean;
  truncate?: boolean;
  underline?: boolean;
  weight?: OreTextWeight;
  wrap?: boolean;
}

/**
 * Properties of the typography presets: those of `Text`, except the size,
 * weight and font that the preset fixes.
 *
 * @category Typography
 * @since 0.1.0
 */
export type TextPresetProps = Omit<TextProps, "font" | "size" | "weight">;

/**
 * A typography preset component, such as `Title1` or `Caption1Strong`.
 *
 * @category Typography
 * @since 0.1.0
 */
export type TextPreset = React.ForwardRefExoticComponent<
  TextPresetProps & React.RefAttributes<HTMLElement>
>;

function joinClassName(base: string, className: string | undefined): string {
  return className ? `${base} ${className}` : base;
}

function renderText(
  props: TextProps,
  ref: React.ForwardedRef<HTMLElement>,
  variant: OreTextVariant | undefined,
): React.ReactElement {
  const {
    align,
    as = "span",
    block,
    children,
    className,
    font,
    italic,
    size,
    strikethrough,
    truncate,
    underline,
    weight,
    wrap,
    ...rest
  } = props;

  return React.createElement(
    as,
    {
      ...rest,
      className: joinClassName("ore-text", className),
      "data-align": align,
      "data-block": block ? "" : undefined,
      "data-font": font,
      "data-italic": italic ? "" : undefined,
      "data-size": size,
      "data-strikethrough": strikethrough ? "" : undefined,
      "data-truncate": truncate ? "" : undefined,
      "data-underline": underline ? "" : undefined,
      "data-variant": variant,
      "data-weight": weight,
      "data-wrap": wrap === false ? "false" : undefined,
      ref,
    },
    children,
  );
}

/**
 * Text in any step of the type ramp, weight and font role. With no properties
 * it is inline 14px SUSE, the same as `Body1`.
 *
 * @category Typography
 * @since 0.1.0
 */
export const Text = React.forwardRef<HTMLElement, TextProps>(
  function Text(props, ref): React.ReactElement {
    return renderText(props, ref, undefined);
  },
);

function createPreset(
  displayName: string,
  variant: OreTextVariant,
): TextPreset {
  const Preset = React.forwardRef<HTMLElement, TextPresetProps>(
    function Preset(props, ref): React.ReactElement {
      return renderText(props, ref, variant);
    },
  );

  Preset.displayName = displayName;
  return Preset;
}

/**
 * 10px prose text, for the smallest annotations.
 *
 * @category Typography
 * @since 0.1.0
 */
export const Caption2: TextPreset = createPreset("Caption2", "caption2");

/**
 * Bold 10px prose text.
 *
 * @category Typography
 * @since 0.1.0
 */
export const Caption2Strong: TextPreset = createPreset(
  "Caption2Strong",
  "caption2-strong",
);

/**
 * 12px prose text, for captions and secondary details.
 *
 * @category Typography
 * @since 0.1.0
 */
export const Caption1: TextPreset = createPreset("Caption1", "caption1");

/**
 * Semibold 12px prose text.
 *
 * @category Typography
 * @since 0.1.0
 */
export const Caption1Strong: TextPreset = createPreset(
  "Caption1Strong",
  "caption1-strong",
);

/**
 * Bold 12px prose text.
 *
 * @category Typography
 * @since 0.1.0
 */
export const Caption1Stronger: TextPreset = createPreset(
  "Caption1Stronger",
  "caption1-stronger",
);

/**
 * 14px prose text, the default size of body copy.
 *
 * @category Typography
 * @since 0.1.0
 */
export const Body1: TextPreset = createPreset("Body1", "body1");

/**
 * Semibold 14px prose text.
 *
 * @category Typography
 * @since 0.1.0
 */
export const Body1Strong: TextPreset = createPreset(
  "Body1Strong",
  "body1-strong",
);

/**
 * Bold 14px prose text.
 *
 * @category Typography
 * @since 0.1.0
 */
export const Body1Stronger: TextPreset = createPreset(
  "Body1Stronger",
  "body1-stronger",
);

/**
 * 16px prose text, for larger body copy.
 *
 * @category Typography
 * @since 0.1.0
 */
export const Body2: TextPreset = createPreset("Body2", "body2");

/**
 * Semibold 16px prose text.
 *
 * @category Typography
 * @since 0.1.0
 */
export const Subtitle2: TextPreset = createPreset("Subtitle2", "subtitle2");

/**
 * Bold 16px prose text.
 *
 * @category Typography
 * @since 0.1.0
 */
export const Subtitle2Stronger: TextPreset = createPreset(
  "Subtitle2Stronger",
  "subtitle2-stronger",
);

/**
 * Semibold 20px prose text.
 *
 * @category Typography
 * @since 0.1.0
 */
export const Subtitle1: TextPreset = createPreset("Subtitle1", "subtitle1");

/**
 * A 24px title in Cinnangles Ten.
 *
 * @category Typography
 * @since 0.1.0
 */
export const Title3: TextPreset = createPreset("Title3", "title3");

/**
 * A 28px title in Cinnangles Ten.
 *
 * @category Typography
 * @since 0.1.0
 */
export const Title2: TextPreset = createPreset("Title2", "title2");

/**
 * A 32px title in Cinnangles Ten.
 *
 * @category Typography
 * @since 0.1.0
 */
export const Title1: TextPreset = createPreset("Title1", "title1");

/**
 * A 40px title in Cinnangles Ten.
 *
 * @category Typography
 * @since 0.1.0
 */
export const LargeTitle: TextPreset = createPreset("LargeTitle", "large-title");

/**
 * 68px display text in Cinnangles Ten, for heroes and splash screens.
 *
 * @category Typography
 * @since 0.1.0
 */
export const Display: TextPreset = createPreset("Display", "display");

/**
 * An element that `Body` can render as. It renders a `div` unless told
 * otherwise.
 *
 * @category Typography
 * @since 0.1.0
 */
export type BodyElement =
  "article" | "aside" | "blockquote" | "div" | "main" | "p" | "section";

/**
 * A step of the type ramp that suits long-form prose, from 10px to 20px.
 *
 * @category Typography
 * @since 0.1.0
 */
export type BodySize = Extract<OreTextSize, 100 | 200 | 300 | 400 | 500>;

/**
 * Properties of `Body`. Its element is `as`, a `div` by default. `size` sets
 * its text size, 400 (16px) by default, and `font` its font role, prose by
 * default. `align` aligns its text.
 *
 * @category Typography
 * @since 0.1.0
 */
export interface BodyProps extends React.HTMLAttributes<HTMLElement> {
  align?: OreTextAlign;
  as?: BodyElement;
  font?: OreTextFont;
  size?: BodySize;
}

/**
 * A block of long-form prose in SUSE: 16px with a 1.5 line height, and its
 * children, such as paragraphs and lists, spaced 0.75em apart. Override the
 * spacing with the `--ore-body-gap` custom property.
 *
 * @category Typography
 * @since 0.1.0
 */
export const Body = React.forwardRef<HTMLElement, BodyProps>(function Body(
  { align, as = "div", children, className, font, size, ...props },
  ref,
): React.ReactElement {
  return React.createElement(
    as,
    {
      ...props,
      className: joinClassName("ore-body", className),
      "data-align": align,
      "data-font": font,
      "data-size": size,
      ref,
    },
    children,
  );
});
