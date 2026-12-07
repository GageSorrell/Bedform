/**
 * Bedrock Ore UI button styles for the Bedform editor themes.
 *
 * @module BedformStudio/BedformTheme/Private/BedformButtonStyle
 *
 * @file      BedformButtonStyle.h
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

// Replaces the editor's stock button styles with Bedrock's Ore UI buttons while a Bedform theme is active.
// (c) 2026 Gage Sorrell. MIT License.

#pragma once

#include "Containers/Array.h"
#include "Containers/Map.h"
#include "Styling/SlateBrush.h"
#include "Styling/SlateTypes.h"
#include "Styling/ToolBarStyle.h"
#include "Templates/SharedPointer.h"

struct FSlateDynamicImageBrush;

namespace BedformTheme
{
    class FButtonStyles
    {
    public:
        void Apply();
        void Restore();

    private:
        struct FBrushes
        {
            FSlateBrush Normal;
            FSlateBrush Hovered;
            FSlateBrush Pressed;
            FSlateBrush Disabled;
        };

        struct FTarget
        {
            ::FButtonStyle* Style = nullptr;
            ::FButtonStyle Original;
            bool bPrimary = false;
        };

        struct FTextTarget
        {
            FTextBlockStyle* Style = nullptr;
            FTextBlockStyle Original;
        };

        // A vertical category toolbar, such as Place Actors', whose toggle buttons form a selection control.
        struct FToolBarTarget
        {
            FToolBarStyle* Style = nullptr;
            FToolBarStyle Original;
            // The width of each button in the column, in Slate units.
            int32 Width = 0;
        };

        void Prepare();
        void Collect();

        bool bPrepared = false;
        bool bApplied = false;
        FBrushes Gray;
        FBrushes Green;
        // The selected category button, painted to fit each column width.
        TMap<int32, FSlateBrush> Selected;
        TArray<TSharedPtr<FSlateDynamicImageBrush>> Textures;
        TArray<FTarget> Targets;
        TArray<FTextTarget> TextTargets;
        TArray<FToolBarTarget> ToolBars;
    };
}
