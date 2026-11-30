/**
 * The entry of `@bedform/ui`: every React component, and the types that the
 * components share with the internal core.
 *
 * @module @bedform/ui/index
 *
 * @file      index.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MPL-2.0
 */

export * from "./components/accordion.js";
export * from "./components/button.js";
export * from "./components/card.js";
export * from "./components/checkbox.js";
export * from "./components/container.js";
export * from "./components/divider.js";
export * from "./components/dropdown.js";
export * from "./components/icon-button.js";
export * from "./components/launch-button.js";
export * from "./components/modal.js";
export * from "./components/navbar.js";
export * from "./components/progress-bar.js";
export * from "./components/progress-ring.js";
export * from "./components/radio.js";
export * from "./components/radio-group.js";
export * from "./components/scrollbar.js";
export * from "./components/select.js";
export * from "./components/slider.js";
export * from "./components/spinner.js";
export * from "./components/switch.js";
export * from "./components/tab-button.js";
export * from "./components/table.js";
export * from "./components/tag.js";
export * from "./components/textarea.js";
export * from "./components/textfield.js";
export * from "./components/toast.js";
export * from "./components/toggles.js";
export * from "./components/tooltip.js";
export * from "./components/typography.js";

export type { OreAccordionElement } from "./core/components/accordion/accordion.js";
export type {
  OreButtonColor,
  OreButtonType,
  OreButtonVariant,
} from "./core/components/button/button.js";
export type { OreCardElement } from "./core/components/card/card.js";
export type { OreCheckboxColor } from "./core/components/checkbox/checkbox.js";
export type {
  OreContainerElement,
  OreContainerVariant,
} from "./core/components/container/container.js";
export type {
  OreDropdownChangeDetail,
  OreDropdownVariant,
} from "./core/components/dropdown/dropdown.js";
export type { OreIconButtonElement } from "./core/components/icon-button/icon-button.js";
export type { OreLaunchButtonElement } from "./core/components/launch-button/launch-button.js";
export type { OreModalElement } from "./core/components/modal/modal.js";
export type { OreNavbarElement } from "./core/components/navbar/navbar.js";
export type { OreProgressBarElement } from "./core/components/progress-bar/progress-bar.js";
export type { OreProgressRingElement } from "./core/components/progress-ring/progress-ring.js";
export type { OreRadioColor } from "./core/components/radio/radio.js";
export type { OreScrollbarElement } from "./core/components/scrollbar/scrollbar.js";
export type {
  OreSliderColor,
  OreSliderOrientation,
  OreSliderVariant,
} from "./core/components/slider/slider.js";
export type { OreSpinnerElement } from "./core/components/spinner/spinner.js";
export type {
  OreSwitchColor,
  OreSwitchVariant,
} from "./core/components/switch/switch.js";
export type {
  OreTabButton,
  OreTabButtonPalette,
} from "./core/components/tab-button/tab-button.js";
export type {
  OreTableSortDetail,
  OreTableSortDirection,
  OreTableVariant,
} from "./core/components/table/table.js";
export type {
  OreTagElement,
  OreTagVariant,
} from "./core/components/tag/tag.js";
export type { OreTextareaWrap } from "./core/components/textarea/textarea.js";
export type {
  OreToastElement,
  OreToastPosition,
  OreToastVariant,
} from "./core/components/toast/toast.js";
export type { OreToggles } from "./core/components/toggles/toggles.js";
export type {
  OreTooltipElement,
  OreTooltipSide,
} from "./core/components/tooltip/tooltip.js";
export type {
  OreTextAlign,
  OreTextFont,
  OreTextSize,
  OreTextVariant,
  OreTextWeight,
} from "./core/components/typography/typography.js";
