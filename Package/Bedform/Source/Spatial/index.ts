/**
 * Explicitly started spatial presentation clients without import-time native services.
 *
 * @module bedform/Spatial/index
 *
 * @file      index.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * Cooperative entity Intent definitions and the explicitly started Canvas request client.
 *
 * @category Exports
 * @since 1.0.0
 */
export * as Intent from "./Intent.js";

/**
 * Pure text metrics, font presence and line layout helpers.
 *
 * @category Exports
 * @since 1.0.0
 */
export * as Measurement from "./Measurement.js";

/**
 * Shared React client APIs, hooks and component types.
 *
 * @category Exports
 * @since 1.0.0
 */
export * as React from "./React/index.js";

/**
 * Explicit spatial runtime startup with injected native services.
 *
 * @category Constructor
 * @since 1.0.0
 */
export { Start } from "./Renderer.js";

/**
 * Managed React roots and surface backend contracts.
 *
 * @category ResourceManagement
 * @since 1.0.0
 */
export * as Renderer from "./Renderer.js";

/**
 * Typed widget navigation sessions and retained pages.
 *
 * @category Exports
 * @since 1.0.0
 */
export * as Navigation from "./Navigation.js";

/**
 * Minecraft-styled nodes, ports and connections for a spatial graph editor.
 *
 * @category Exports
 * @since 1.0.0
 */
export * as NodeEditor from "./NodeEditor.js";

/**
 * Typed spatial component and theme foundations.
 *
 * @category Constructor
 * @since 1.0.0
 */
export * as Components from "./Components.js";

/**
 * Hooks for controlled spatial forms, field feedback and Button submission.
 *
 * @category Model
 * @since 1.0.0
 */
export * as Form from "./Form.js";

/**
 * Vanilla HUD metrics and Canvas painting for committed Bar components.
 *
 * @category Exports
 * @since 1.0.0
 */
export * as BarArt from "./BarArt.js";

/**
 * Shared committed geometry and local/world coordinate conversion.
 *
 * @category Transforming
 * @since 1.0.0
 */
export * as Layout from "./Layout.js";

/**
 * Crosshair targeting, world occlusion, eligibility and per-player pointer lines.
 *
 * @category Exports
 * @since 1.0.0
 */
export * as Pointer from "./Pointer.js";

/**
 * Client-local focus geometry: when a control's rectangle has one owner, and where it lies relative
 * to a visual actor, so a resource pack can resolve hover from each viewer's camera every frame.
 *
 * @category Exports
 * @since 1.0.0
 */
export * as Focus from "./Focus.js";

/**
 * Reusable access controllers: player limits, locks and nested admission policies.
 *
 * @category Exports
 * @since 1.0.0
 */
export * as Access from "./Access.js";

/**
 * Native input routing: interaction proxies, registered gesture items and per-player gestures.
 *
 * @category Exports
 * @since 1.0.0
 */
export * as Interaction from "./Interaction.js";

/**
 * Modal text editors for Input and TextArea, and the default native form editor.
 *
 * @category Exports
 * @since 1.0.0
 */
export * as TextEditor from "./TextEditor.js";

/**
 * Explicit private TextPrimitive presentation using the committed text layout.
 *
 * @category Factory
 * @since 1.0.0
 */
export * as Text from "./Text.js";

/**
 * Canvas inventory frames and viewer-scoped native item holders.
 *
 * @category Factory
 * @since 1.0.0
 */
export * as Inventory from "./Inventory.js";

/**
 * Immutable light, dark and inherited theme selections.
 *
 * @category Model
 * @since 1.0.0
 */
export * as ThemeMode from "./ThemeMode.js";
