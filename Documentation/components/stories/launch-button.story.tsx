/**
 * The interactive preview of the launch button on its documentation page.
 *
 * @module @bedform/ui-documentation/components/stories/launch-button.story
 *
 * @file      launch-button.story.tsx
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MPL-2.0
 */

"use client";

import { defineStoryFactory } from "@fumadocs/story/next/client";
import { LaunchButton } from "@bedform/ui/launch-button";

/**
 * The controls of the launch button preview.
 *
 * @category Stories
 * @since 0.1.0
 */
interface LaunchButtonPreviewProps {
    disabled: boolean;
    label: string;
    type: "button" | "reset" | "submit";
}

/**
 * Renders one launch button from the preview controls.
 *
 * @category Stories
 * @since 0.1.0
 */
function LaunchButtonPreview({
    disabled,
    label,
    type,
}: LaunchButtonPreviewProps) {
    return (
        <LaunchButton disabled={disabled} type={type}>
            {label}
        </LaunchButton>
    );
}

const { defineStory } = defineStoryFactory();

/**
 * The launch button story and its default controls.
 *
 * @category Stories
 * @since 0.1.0
 */
export const launchButtonStory = defineStory({
    Component: LaunchButtonPreview,
    displayName: "Launch Button",
    args: {
        initial: {
            disabled: false,
            label: "Play",
            type: "button",
        },
    },
});

/**
 * The launch button preview with its control panel.
 *
 * @category Stories
 * @since 0.1.0
 */
export const LaunchButtonStory = launchButtonStory.WithControl;
