/**
 * Typed spatial component props, layout values and Minecraft-style theme tokens.
 *
 * @module bedform/Spatial/ComponentTypes
 *
 * @file      ComponentTypes.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type { BarKind } from "./BarArt.js";
import type { FrameVariant } from "../Canvas/Frame.js";
import type { ImageDescriptor } from "../Canvas/Image.js";
import type { RasterInput } from "./Internal/RasterSource.js";
import type { ReactElement } from "./React/index.js";
import type { Ref } from "react";
import type { ThemeMode } from "./ThemeMode.js";
import type { TintInput } from "../Canvas/Color.js";

/**
 * Element children and conditional arrays; scalar text is admitted only by Text.
 *
 * @category Model
 * @since 1.0.0
 */
export type Child = ReactElement | boolean | null | undefined | ReadonlyArray<Child>;

/**
 * Inline text and nested Text elements. JSX erases element identity; runtime validation is authoritative.
 *
 * @category Model
 * @since 1.0.0
 */
export type TextChild =
    | string
    | number
    | bigint
    | boolean
    | null
    | undefined
    | ReactElement<TextProps>
    | ReadonlyArray<TextChild>;

/**
 * A point or direction in world coordinates.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Vector {
    readonly x: number;
    readonly y: number;
    readonly z: number;
}

/**
 * An arbitrary rigid orientation; finite nonzero quaternions are normalized.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Quaternion {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly w: number;
}

/**
 * A rigid pose with no scale or Euler/yaw restriction.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Pose {
    readonly position: Vector;
    readonly rotation: Quaternion;
}

/**
 * A native dimension identity; a plain identifier string is also accepted by View.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Dimension {
    readonly id: string;
}

/**
 * Nonnegative padding in layout pixels.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Insets {
    readonly Top?: number;
    readonly Right?: number;
    readonly Bottom?: number;
    readonly Left?: number;
}

/**
 * Live access-policy metadata retained for the pointer/admission layer.
 *
 * @category Model
 * @since 1.0.0
 */
export interface AccessPolicy {
    readonly MaxPlayers?: number;
    readonly LockedTo?: string;
    readonly Allows?: (viewerId: string) => boolean;
}

/**
 * Why an aimed surface is not an eligible interactive target: its control or pointer is disabled, it
 * lies beyond the pointer's maximum distance, the held item fails a required item, or an access policy
 * denies the player.
 *
 * @category Model
 * @since 1.0.0
 */
export type PointerDenial = "disabled" | "distance" | "item" | "access";

/**
 * A player's input as sampled by the pointer: the held item's type identifier, if any, and whether a
 * Use press was observed within the brief press-feedback window.
 *
 * @category Model
 * @since 1.0.0
 */
export interface PointerInput {
    readonly HeldItem?: string;
    readonly Use: boolean;
}

/**
 * The aimed surface passed to a pointer color callback. Id and Type identify the committed layout item
 * that is the interactive target, or the topmost hit surface when nothing interactive was hit. Part is
 * "track" when a ScrollView's scrollbar track was hit, including a hover track that is not drawn.
 *
 * @category Model
 * @since 1.0.0
 */
export interface PointerTarget {
    readonly Id: number;
    readonly Type: string;
    readonly Part: "content" | "track";
    readonly Interactive: boolean;
    readonly Distance: number;
}

/**
 * Inputs to a reactive pointer color callback. Eligible is true exactly when the target is interactive
 * and has no Denial. Default is the color the pointer would use without the callback.
 *
 * @category Model
 * @since 1.0.0
 */
export interface PointerColorContext {
    readonly ViewerId: string;
    readonly Target: PointerTarget;
    readonly Input: PointerInput;
    readonly Denial?: PointerDenial;
    readonly Eligible: boolean;
    readonly Default: TintInput;
}

/**
 * Pointer admission and line-visibility metadata; hiding the line does not hide targets or remove the
 * player from access counting. MaxDistance, in blocks from the eye, hides the line and rejects
 * interaction beyond it. Color chooses the line color from the current target, input and denial;
 * returning undefined keeps the default.
 *
 * @category Model
 * @since 1.0.0
 */
export interface PointerSettings {
    readonly Enabled?: boolean;
    readonly Visible?: boolean;
    readonly MaxDistance?: number;
    readonly Color?: (context: PointerColorContext) => TintInput | undefined;
}

/**
 * A point in a View's local layout pixels, X right and Y down.
 *
 * @category Model
 * @since 1.0.0
 */
export interface LocalPoint {
    readonly X: number;
    readonly Y: number;
}

/**
 * Bézier control points in pixels relative to the widget's top-left corner. Two points define a
 * line, three a quadratic curve, and four a cubic curve.
 *
 * @category Model
 * @since 1.0.0
 */
export type BezierPoints =
    | readonly [LocalPoint, LocalPoint]
    | readonly [LocalPoint, LocalPoint, LocalPoint]
    | readonly [LocalPoint, LocalPoint, LocalPoint, LocalPoint];

/**
 * An unlit stroke in the View plane. Thickness defaults to two pixels. Editing requests finer
 * tessellation while a consumer is changing the control points. ShowControlPoints defaults to
 * true and draws the control polygon and point markers as read-only particles.
 *
 * @category Model
 * @since 1.0.0
 */
export interface PathProps extends Omit<BoxProps,
    "BackgroundColor" | "OnActivate" | "OnUseStart" | "OnUseMove" | "OnUseRelease" | "OnCancel"> {
    readonly Points: BezierPoints;
    readonly Thickness?: number;
    readonly Editing?: boolean;
    readonly ShowControlPoints?: boolean;
}

/**
 * A responsive Path with an editable endpoint. Arrow defaults to true. ArrowSize is the length
 * of each arrow arm in pixels and defaults to four times Thickness. OnEndpointChange fires when
 * the viewer confirms the endpoint with Use. The root keeps the edit until the supplied end
 * point changes. Disabled turns off interaction and leaves the edge visible. ShowControlPoints
 * defaults to false and enables the read-only particle guides for debugging.
 *
 * @category Model
 * @since 1.0.0
 */
export interface EdgeProps extends PathProps {
    readonly Arrow?: boolean;
    readonly ArrowSize?: number;
    readonly Disabled?: boolean;
    readonly OnEndpointChange?: (point: LocalPoint, playerId: string) => void;
}

/**
 * Why an active gesture was cancelled rather than released:
 *
 * - "item": the held item changed;
 * - "requirement": a required item no longer matches the held item;
 * - "access": an access policy no longer admits the player;
 * - "disabled": the control or its pointer was disabled;
 * - "distance": the control now lies beyond its pointer's maximum distance;
 * - "removed": the control was unmounted, hidden, clipped out of its viewport or lost its scrollbar;
 * - "audience": the player no longer holds a presentation lease on the root;
 * - "disconnect": the player left or became invalid;
 * - "dimension": the player changed dimension or the View moved to another one;
 * - "death": the player died;
 * - "stop": the native item use stopped or completed without a release;
 * - "replaced": a new gesture began before this one ended;
 * - "disposed": the interaction router stopped.
 *
 * @category Model
 * @since 1.0.0
 */
export type CancelReason =
    | "item"
    | "requirement"
    | "access"
    | "disabled"
    | "distance"
    | "removed"
    | "audience"
    | "disconnect"
    | "dimension"
    | "death"
    | "stop"
    | "replaced"
    | "disposed";

/**
 * A routed control event. "activate" comes from an ordinary native Use through an interaction proxy,
 * or from releasing a registered gesture item over a press-style control; "useStart" and "useRelease"
 * bracket a registered item's native use. "useMove" follows changes in the aimed point while the
 * item is held. "cancel" ends a gesture without a release. TargetId is the
 * committed layout item of the control. Part is "track" for a ScrollView scrollbar track. Point is the
 * local point aimed at, when the ray meets the control's View. Item is the gesture item's type id.
 * Reason accompanies "cancel".
 *
 * @category Model
 * @since 1.0.0
 */
export interface Activation {
    readonly ViewerId: string;
    readonly TargetId: number;
    readonly Kind: "activate" | "useStart" | "useMove" | "useRelease" | "cancel";
    readonly Part?: "content" | "track";
    readonly Point?: LocalPoint;
    readonly Item?: string;
    readonly Reason?: CancelReason;
}

/**
 * Reactive box layout and ancestor policy inputs. Auto sizes use content; flex growth never shrinks.
 * Higher Layer values paint in front; overlapping equal-layer boxes paint in tree order. RequiredItem
 * restricts this item and its descendants to players holding that item, together with every ancestor's
 * requirement. Any of the interaction callbacks (OnActivate, OnUseStart, OnUseMove, OnUseRelease,
 * OnCancel) make the item an interactive control; Spatial/Interaction routes native input to them.
 *
 * @category Model
 * @since 1.0.0
 */
export interface BoxProps {
    readonly Width?: number | "auto";
    readonly Height?: number | "auto";
    readonly MinWidth?: number;
    readonly MinHeight?: number;
    readonly Padding?: number | Insets;
    readonly Gap?: number;
    readonly Align?: "start" | "center" | "end" | "stretch";
    readonly Justify?: "start" | "center" | "end" | "space-between";
    readonly Grow?: number;
    readonly Position?: "relative" | "absolute";
    readonly X?: number;
    readonly Y?: number;
    readonly Layer?: number;
    readonly Visible?: boolean;
    readonly Color?: TintInput;
    readonly BackgroundColor?: TintInput;
    readonly RequiredItem?: string;
    readonly Access?: AccessPolicy;
    readonly Pointer?: PointerSettings;
    readonly OnActivate?: (event: Activation) => void;
    readonly OnUseStart?: (event: Activation) => void;
    readonly OnUseMove?: (event: Activation) => void;
    readonly OnUseRelease?: (event: Activation) => void;
    readonly OnCancel?: (event: Activation) => void;
}

/**
 * Ordinary React element children with no bare scalar display text.
 *
 * @category Model
 * @since 1.0.0
 */
export interface ContainerProps extends BoxProps {
    readonly children?: Child;
}

/**
 * A field's presentation state, independent of the child control's interaction state.
 *
 * @category Model
 * @since 1.0.0
 */
export type FieldStatus = "idle" | "warn" | "error" | "success";

/**
 * Labels a single spatial control and optionally shows supporting text and a status message.
 * The child keeps its own value, interaction and appearance. Status defaults to idle.
 *
 * @category Model
 * @since 1.0.0
 */
export interface FieldProps extends BoxProps {
    readonly Label: TextChild;
    readonly Subtitle?: TextChild;
    readonly Status?: FieldStatus;
    readonly Message?: TextChild;
    readonly children: ReactElement;
}

/**
 * Default number of layout pixels spanning one block of a spatial View.
 *
 * @category Constant
 * @since 1.0.0
 */
export const DefaultPixelsPerBlock = 36 as const;

/**
 * One world-space widget: dimension, rigid pose and local X-right/Y-down pixels.
 * PixelsPerBlock defaults to 36.
 * LayerDepth is a positive minimum separation in blocks for overlapping paint entries, default 0.03.
 * Loading keeps image previews visible while true or while the supplied page promise is pending.
 * ImageHttp supplies server-net GET requests for URL images in this view.
 *
 * @category Model
 * @since 1.0.0
 */
export interface ViewProps extends ContainerProps {
    readonly Dimension: string | Dimension;
    readonly Transform?: Pose;
    readonly PixelsPerBlock?: number;
    readonly LayerDepth?: number;
    readonly Loading?: boolean | PromiseLike<unknown>;
    readonly ImageHttp?: ImageHttp;
}

/**
 * A Legacy-font replacement value; font mapping is owned by the text renderer.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Replacement {
    readonly Replace: string;
}

/**
 * Fonts selectable by spatial Text. Button and TabButton labels default to Legacy.
 * Other Text defaults to Mojangles.
 *
 * @category Constant
 * @since 1.0.0
 */
export const TextFont = Object.freeze({ Legacy: "Legacy",
    Mojangles: "Mojangles",
    Ten: "Ten" } as const);

/**
 * Requested unsupported-character policy. A callback receives the character, its UTF-16 index
 * within the original source line, and that line before substitution or wrapping.
 *
 * @category Model
 * @since 1.0.0
 */
export type Fallback =
    | "Mojangles"
    | "Omit"
    | "Error"
    | Replacement
    | ((character: string, index: number, line: string) => string);

/**
 * Text layout and inline color runs; nested Text may only change Color and repeat equal font settings.
 *
 * @category Model
 * @since 1.0.0
 */
export interface TextProps extends BoxProps {
    readonly children?: TextChild;
    readonly Font?: (typeof TextFont)[keyof typeof TextFont];
    readonly Fallback?: Fallback;
    readonly FallbackScope?: "Line" | "Text";
    readonly LineGap?: number;
    readonly TextAlign?: "start" | "center" | "end";
    readonly Measure?: (line: string, font: NonNullable<TextProps["Font"]>) => number | undefined;
}

/**
 * A general-purpose column container.
 *
 * @category Model
 * @since 1.0.0
 */
export interface PanelProps extends ContainerProps {
    readonly Direction?: "row" | "column";
}

/**
 * The GET contract implemented by `http` from `@bedform/server-net`.
 *
 * @category Interface
 * @since 1.0.0
 */
export interface ImageHttp
{
    readonly get: (url: string) => PromiseLike<ImageHttpResponse>;
}

/**
 * An HTTP status and the response text exposed by Bedrock.
 *
 * @category Model
 * @since 1.0.0
 */
export interface ImageHttpResponse
{
    readonly status: number;
    readonly body: string;
}

/**
 * Optional thumbnail and preview budgets. SourceResolution caps the thumbnail's longest raster
 * edge. Resolution sets the number of rendered octant samples along the longest edge.
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface ImagePlaceholder
{
    readonly Source?: RasterInput;
    readonly SourceResolution?: number;
    readonly Resolution?: number;
}

/**
 * A generated Canvas descriptor or runtime PNG, JPEG, WebP, AVIF or GIF.
 * Animated GIF playback is capped at 12 frames per second. Width and Height reserve space.
 * Fill uses the parent's content box. ObjectFit defaults to "fill". Colors defaults to 8.
 * Dither defaults to adaptive diffusion. A number from zero to one fixes its strength.
 * PixelSize is measured in blocks and Resolution counts pixels along the longest image edge.
 * Load overrides the enclosing View's ImageHttp transport. Placeholder shows through image and
 * View loading. BlurDataURL supplies an inline thumbnail for the "blur" mode.
 *
 * @category Model
 * @since 1.0.0
 */
export interface ImageProps extends BoxProps {
    readonly Source: ImageDescriptor | RasterInput;
    readonly Fill?: boolean;
    readonly ObjectFit?: "contain" | "cover" | "fill";
    readonly Colors?: number | false;
    readonly Dither?: boolean | number;
    readonly PixelSize?: number;
    readonly Resolution?: number;
    readonly Load?: (url: string) => RasterInput | PromiseLike<RasterInput>;
    readonly Placeholder?: ImagePlaceholder | "empty" | "blur" | `data:image/${string}`;
    readonly BlurDataURL?: string;
    readonly OnLoad?: () => void;
    readonly OnError?: (error: Error) => void;
    readonly children?: never;
}

/**
 * An item type ID. The native backend supports plain flat icons and ordinary cubic blocks.
 * Presentation can disambiguate an item whose ID also names a block. Quantity defaults to one
 * and cannot exceed the native stack maximum. Higher quantities draw a bottom-right count.
 *
 * @category Model
 * @since 1.0.0
 */
export interface ItemStackProps extends BoxProps {
    readonly Item: string;
    readonly Presentation?: "flat" | "block";
    readonly Quantity?: number;
    readonly children?: never;
}

/**
 * No child or one ItemStack after fragment/conditional/composite resolution.
 *
 * @category Model
 * @since 1.0.0
 */
export interface SlotProps extends BoxProps {
    readonly children?: ReactElement<ItemStackProps> | boolean | null;
}

/**
 * A clipped viewport with controlled offsets. The scrollbar defaults to always visible on overflow.
 * Hover mode reveals it over the track and retains it during an active gesture. Arrows default off.
 * OnScroll receives a clamped offset from a rail click, arrow step or registered thumb drag.
 * ItemStack and Mob descendants are unsupported because their actors cannot be clipped.
 *
 * @category Model
 * @since 1.0.0
 */
export interface ScrollViewProps extends ContainerProps {
    readonly ScrollX?: number;
    readonly ScrollY?: number;
    readonly Orientation?: "vertical" | "horizontal";
    readonly scrollbarVisibility?: "always" | "hidden" | "hover";
    readonly Arrows?: boolean;
    readonly OnScroll?: (offset: LocalPoint, event: Activation) => void;
}

/**
 * Reactive pause or raised appearance with Text children for labels. Pause defaults to
 * 28 layout pixels high and uses container or content width. Raised follows the disconnect
 * screen's 128-by-26 template. Explicit dimensions override the corresponding defaults.
 * The purple variant uses the Realms palette. Light-blue hover is available for pause
 * buttons with an opaque gray background.
 *
 * @category Model
 * @since 1.0.0
 */
export interface ButtonProps extends ContainerProps {
    readonly appearance?: "pause" | "raised";
    readonly variant?: "gray" | "purple";
    readonly hoverColor?: "light-blue";
    readonly Disabled?: boolean;
}

/**
 * Controlled toggle state; changing appearance or value does not change component identity.
 *
 * @category Model
 * @since 1.0.0
 */
export interface ToggleProps extends ContainerProps {
    readonly Checked: boolean;
    readonly Disabled?: boolean;
    readonly OnChange?: (checked: boolean, event: Activation) => void;
}

/**
 * Controlled finite slider range and value, with optional Text content. Step is a positive finite
 * interval measured from Min. Input snaps to those intervals and can also reach Max.
 *
 * @category Model
 * @since 1.0.0
 */
export interface SliderProps extends ContainerProps {
    readonly Value: number;
    readonly Min?: number;
    readonly Max?: number;
    readonly Step?: number;
    readonly Disabled?: boolean;
    readonly OnChange?: (value: number, event: Activation) => void;
}

/**
 * How a text field presents itself while a player edits it in the modal editor:
 *
 * - "live": the field shows the draft as it is typed, followed by a caret;
 * - "unchanged": the field keeps showing its committed Value, as if nobody were editing it;
 * - "concealed": the field hides its contents behind a pending style, distinct from Disabled,
 *   that shows an edit is in progress without revealing the draft.
 *
 * @category Model
 * @since 1.0.0
 */
export type EditingDisplay = "live" | "unchanged" | "concealed";

/**
 * Why a text field's modal editor closed:
 *
 * - "confirm": the player confirmed the draft, which OnChange has received;
 * - "cancel": the player cancelled or dismissed the editor;
 * - "busy": the client was showing another screen, so the editor never opened;
 * - "removed": the field was unmounted, hidden or disabled while the editor was open;
 * - "disconnect": the player left or became invalid;
 * - "disposed": the interaction router stopped;
 * - "error": the editor failed to open or to close normally.
 *
 * @category Model
 * @since 1.0.0
 */
export type EditOutcome = "confirm" | "cancel" | "busy" | "removed" | "disconnect" | "disposed" | "error";

/**
 * A controlled single-line text field, the spatial counterpart of HTML `<input>`. Using it opens a
 * modal editor for that player: a native form with one text box, Confirm and Cancel. EditorTitle and
 * EditorLabel title the form and label its text box; they default to "Edit text" and the Placeholder.
 *
 * Value is the committed text and Placeholder the hint drawn while it is empty. OnFocus reports the
 * editor opening, OnInput every draft change while it is open, OnChange the confirmed text, and OnBlur
 * the editor closing with its outcome; every callback receives the activation that opened the editor.
 * MaxLength truncates drafts. EditingDisplay chooses what the field shows while the editor is open
 * and defaults to "live". Disabled fields deny the pointer and never open an editor, and an open
 * editor closes when its field is disabled, hidden or unmounted.
 *
 * The field draws a border around its surface. Color tints the text and BackgroundColor the surface;
 * Padding insets the text inside the border. Width and Height default to 120 and 20 layout pixels.
 * The text keeps to one line: overflow is cut at the end, and live drafts keep their end in view.
 * Formatting codes (§) and NUL never reach the rendered text. The field takes no children.
 *
 * @category Model
 * @since 1.0.0
 */
export interface InputProps extends BoxProps {
    readonly Value: string;
    readonly Placeholder?: string;
    readonly Disabled?: boolean;
    readonly MaxLength?: number;
    readonly EditingDisplay?: EditingDisplay;
    readonly EditorTitle?: string;
    readonly EditorLabel?: string;
    readonly Font?: TextProps["Font"];
    readonly TextAlign?: TextProps["TextAlign"];
    readonly OnFocus?: (event: Activation) => void;
    readonly OnInput?: (value: string, event: Activation) => void;
    readonly OnChange?: (value: string, event: Activation) => void;
    readonly OnBlur?: (outcome: EditOutcome, event: Activation) => void;
    readonly children?: never;
}

/**
 * A controlled multiline text field, the spatial counterpart of HTML `<textarea>`, with the same
 * editor, callbacks and EditingDisplay as Input. Text wraps to the field's width, and line breaks in
 * Value are kept. Rows, default 4, sets the visible line count and the default Height; Width defaults
 * to 160. Lines beyond Rows are cut, and live drafts keep their last lines in view. The native text
 * box accepts a single line of typing, so players cannot add line breaks themselves.
 *
 * @category Model
 * @since 1.0.0
 */
export interface TextAreaProps extends InputProps {
    readonly Rows?: number;
    readonly LineGap?: number;
}

/**
 * Presentation actor descriptor with no arbitrary children; native actors and cosmetic refs remain separate.
 *
 * @category Model
 * @since 1.0.0
 */
export interface MobProps extends BoxProps {
    readonly Type: string;
    readonly children?: never;
}

/**
 * The five GitHub Flavored Markdown alert kinds, which are also their standard headings.
 *
 * @category Model
 * @since 1.0.0
 */
export type CalloutKind = "Note" | "Tip" | "Important" | "Warning" | "Caution";

/**
 * A GFM-style alert drawn as a pixel frame in the kind's accent color, thicker on the left, around
 * a body surface that holds an accent-tinted icon, the heading and then the children. All props are
 * reactive and keep the callout's mounted identity.
 *
 * Heading replaces the standard heading (the Kind name) with an explicit Text element; either heading
 * defaults to the accent color. Body Text defaults to the theme's readable callout foreground.
 * Color overrides the accent and BackgroundColor overrides the body surface. Padding, Gap, Align and
 * Justify lay out the body; the frame and heading row come from the theme's Callout tokens. Baked
 * glyph-page ink (dark gray) does not follow these colors, so it reads poorly on dark callouts.
 *
 * @category Model
 * @since 1.0.0
 */
export interface CalloutProps extends ContainerProps {
    readonly Kind: CalloutKind;
    readonly Heading?: ReactElement<TextProps>;
}

/**
 * A noninteractive separator that participates in layout like any other box. Length runs along the
 * orientation and Thickness across it, defaulting to 16 and 1 layout pixels; an explicit Width or
 * Height takes precedence. Color, else BackgroundColor, sets the line color, which defaults to the
 * theme's Divider token. It has no children and accepts no interaction callbacks, so it never owns an
 * input proxy.
 *
 * @category Model
 * @since 1.0.0
 */
export interface DividerProps
    extends Omit<BoxProps, "OnActivate" | "OnUseStart" | "OnUseRelease" | "OnCancel"> {
    readonly Orientation?: "horizontal" | "vertical";
    readonly Thickness?: number;
    readonly Length?: number;
    readonly children?: never;
}

/**
 * Controlled HUD meter, defaulting to health. Width and Height default to the selected artwork's
 * native size. Finite values are clamped to zero through Maximum, and a zero Maximum paints an
 * empty meter. Color tints the artwork, and any optional overlay label is an explicit Text child.
 *
 * @category Model
 * @since 1.0.0
 */
export interface BarProps extends ContainerProps {
    readonly Value: number;
    readonly Maximum: number;
    readonly Kind?: BarKind;
}

/**
 * Leaf prop contract reused by the later generated glyph catalogue; no placeholder Glyph component is
 * exported.
 *
 * @category Model
 * @since 1.0.0
 */
export interface GlyphProps extends BoxProps {
    readonly children?: never;
}

/**
 * A TabButton strip attached above the upper-right edge of its framed panel, at most one per panel.
 * Inset moves the strip left from the frame's right edge; Overlap moves it down over the frame's top
 * edge, up to the strip's own height. The frame owns placement, so Position, X, Y and Grow are
 * rejected. Buttons default to bottom alignment on the frame edge and paint one layer above the frame.
 * A strip wider than the frame's width less Inset is hidden, including every hit target.
 *
 * @category Model
 * @since 1.0.0
 */
export interface TabsProps extends Omit<BoxProps, "Position" | "X" | "Y" | "Grow"> {
    readonly Overlap?: number;
    readonly Inset?: number;
    readonly children?:
        | ReactElement<TabButtonProps>
        | boolean
        | null
        | ReadonlyArray<ReactElement<TabButtonProps> | boolean | null>;
}

/**
 * The literal TabButton appearances: "recipe", the default, and "subtle".
 *
 * @category Model
 * @since 1.0.0
 */
export type TabButtonAppearance = "recipe" | "subtle";

/**
 * A button in a Tabs strip, styled after the crafting screen. Placement outside Tabs is rejected.
 *
 * appearance "recipe" (the default) is a beveled recipe selector: 25 by 27 layout pixels, with
 * centered content for a 17-pixel icon such as `TabIcon.RecipeBook`. Its selected face stays
 * depressed while Selected. Use `<Tabs Overlap={ 4 }>` to join the toolbar to its panel.
 * appearance "subtle" is the toolbar's documentation and close square: 15 by 15 with no padding,
 * transparent at rest and a flat
 * fill on hover and press. Place `TabIcon.Documentation` or `TabIcon.Close` as an Image child for the
 * native icons, or any other Image or Text content; a renderer gives untinted icon masks and Text the
 * state's ink color. Explicit sizes and padding override these defaults, and every prop is reactive
 * without remounting the button or its content.
 *
 * Selected is caller-controlled and independent of appearance: activation only invokes the caller's
 * callbacks and never changes Selected, opens documentation or disposes a root, so an action tab
 * never becomes selected. Disabled tabs are denied as targets and never activate. Label is a nonempty
 * accessible name for icon-only content, such as the client's "Close" or "How to Play", that
 * renderers may show as a tooltip; it never draws
 * or affects layout itself.
 *
 * @category Model
 * @since 1.0.0
 */
export interface TabButtonProps extends ContainerProps {
    readonly appearance?: TabButtonAppearance;
    readonly Selected?: boolean;
    readonly Disabled?: boolean;
    readonly Label?: string;
}

/**
 * The native frame drawn around a framed panel; see `bedform/Canvas/Frame`.
 *
 * @category Model
 * @since 1.0.0
 */
export type { FrameVariant };

/**
 * A rounded native screen frame around ordinary children, which lay out in its content area.
 *
 * Variant selects the art: "crafting" (the default) and "furnace" are the same rounded gray frame
 * with a solid #C6C6C6 interior, because both vanilla screens draw `dialog_background_opaque`;
 * "loading" is the world-loading container, with a 23-pixel top band and a hollow interior filled
 * #090909 at 80% alpha. BackgroundColor, when set, replaces only the interior; the borders keep
 * their native pixels. Padding defaults to the variant's border plus the theme's FramePadding less
 * the opaque frame's 4-pixel border (8 on every side for crafting and furnace; 12, 27, 12 and 12 for
 * loading). The frame never draws smaller than the sum of its opposite borders, so its corners are
 * never scaled; MinWidth and MinHeight default to the larger of that and the theme minimums. Every
 * prop is reactive, and changing Variant restyles the mounted panel without remounting children.
 *
 * Placement: a framed panel must be a top-level visual child of View. Context providers, fragments,
 * InputScope and user components may wrap it, but any visual, layout or interactive host between the
 * panel and its View is rejected, including another framed panel and hosts above a provider. JSX
 * erases element types, so this rule is not checked at compile time; the renderer enforces it on
 * every commit, reporting a catchable render error and committing no partial surface or hit target.
 * A Tabs strip attaches above the frame's upper-right outer edge.
 *
 * @category Model
 * @since 1.0.0
 */
export interface FramedPanelProps extends ContainerProps {
    readonly Variant?: FrameVariant;
}

/**
 * A framed panel with a centered Text title and a dark translucent body. The title takes the
 * available inner width and wraps using the usual Text rules. The height expands to fit the title,
 * gap and padded body. Align, Direction, Gap and Justify arrange the body children, and TitleGap
 * controls the spacing above the body. In the loading variant, BackgroundColor colors the well.
 *
 * @category Model
 * @since 1.0.0
 */
export interface TitledPanelProps extends FramedPanelProps {
    readonly Title: ReactElement<TextProps>;
    readonly TitleGap?: number;
}

/**
 * Imperative visibility controls for a mounted modal.
 *
 * @category Model
 * @since 1.0.0
 */
export interface ModalHandle {
    readonly Open: () => void;
    readonly Close: () => void;
}

export namespace ModalProps
{
    /**
     * An optional action beside Close. The callback may close the modal or navigate.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Action {
        readonly Label: string;
        readonly Icon?: ImageDescriptor;
        readonly OnActivate: NonNullable<ButtonProps["OnActivate"]>;
    }
}

/**
 * An initially closed overlay centered on its top-level framed panel or View. Body elements may
 * present read-only content, including scrollable content. Width defaults to 128 layout pixels.
 *
 * @category Model
 * @since 1.0.0
 */
export interface ModalProps {
    readonly ref?: Ref<ModalHandle>;
    readonly Title?: TextChild;
    readonly children?: Child;
    readonly Action?: ModalProps.Action;
    readonly Width?: number;
}

/**
 * Nonvisual inherited item/access policies without a layout or clipping box.
 *
 * @category Model
 * @since 1.0.0
 */
export interface InputScopeProps {
    readonly children?: Child;
    readonly RequiredItem?: string;
    readonly Access?: AccessPolicy;
}

export namespace ThemeTokens
{
    /**
     * Callout colors and pixel metrics. Surface and Foreground are the body's readable pair, and each
     * kind's accent colors its frame, icon and default heading against that surface. FrameWidth is
     * the frame's thickness on the top, right and bottom; AccentWidth is its thickness on the left.
     * Padding and Gap lay out the body and HeadingGap separates the icon from the heading.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Callout
    {
        readonly Surface: TintInput;
        readonly Foreground: TintInput;
        readonly Note: TintInput;
        readonly Tip: TintInput;
        readonly Important: TintInput;
        readonly Warning: TintInput;
        readonly Caution: TintInput;
        readonly FrameWidth: number;
        readonly AccentWidth: number;
        readonly Padding: number;
        readonly Gap: number;
        readonly HeadingGap: number;
    }

    /**
     * Text field (Input and TextArea) colors and pixel metrics. Surface, Border and Foreground draw an
     * idle field, Placeholder its hint, and ActiveBorder the border while an editor is open. A
     * concealed edit draws PendingSurface with PendingForeground's ellipsis instead of the text. The
     * Disabled colors draw a disabled field. BorderWidth is the border's thickness and Padding the
     * horizontal inset of the text.
     *
     * @category Model
     * @since 1.0.0
     */
    export interface Field
    {
        readonly Surface: TintInput;
        readonly Border: TintInput;
        readonly ActiveBorder: TintInput;
        readonly Foreground: TintInput;
        readonly Placeholder: TintInput;
        readonly PendingSurface: TintInput;
        readonly PendingForeground: TintInput;
        readonly DisabledSurface: TintInput;
        readonly DisabledBorder: TintInput;
        readonly DisabledForeground: TintInput;
        readonly BorderWidth: number;
        readonly Padding: number;
    }
}

/**
 * Customizable Minecraft-style palette and logical layout defaults; asset silhouettes require later
 * client qualification. Divider is the default separator color.
 *
 * @category Model
 * @since 1.0.0
 */
export interface ThemeTokens {
    readonly BarTint: TintInput;
    readonly BossBarTint: TintInput;
    readonly Foreground: TintInput;
    readonly Background: TintInput;
    readonly Control: TintInput;
    readonly Content: TintInput;
    readonly Divider: TintInput;
    readonly FramePadding: number;
    readonly ContentPadding: number;
    readonly ControlPadding: number;
    readonly FrameMinWidth: number;
    readonly FrameMinHeight: number;
    readonly TabGap: number;
    readonly TitleGap: number;
    readonly Callout: ThemeTokens.Callout;
    readonly Field: ThemeTokens.Field;
}

/**
 * Partial theme token overrides; Callout and Field overrides merge with the inherited tokens.
 *
 * @category Model
 * @since 1.0.0
 */
export interface ThemeTokenOverrides extends Partial<Omit<ThemeTokens, "Callout" | "Field">> {
    readonly Callout?: Partial<ThemeTokens.Callout>;
    readonly Field?: Partial<ThemeTokens.Field>;
}

/**
 * Reactive nonvisual theme provider; omission inherits the enclosing theme, defaulting to dark.
 *
 * @category Model
 * @since 1.0.0
 */
export interface ThemeProviderProps {
    readonly theme?: ThemeMode.Resolved.Literal | ThemeMode.Resolved;
    readonly Tokens?: ThemeTokenOverrides;
    readonly children?: Child;
}
