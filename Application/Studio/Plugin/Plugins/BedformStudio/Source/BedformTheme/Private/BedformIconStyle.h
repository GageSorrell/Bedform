/**
 * Bedrock-style icons for the level viewport's toolbar while a Bedform theme is active.
 *
 * @module BedformStudio/BedformTheme/Private/BedformIconStyle
 *
 * @file      BedformIconStyle.h
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

// Replaces the level viewport toolbar's icons with Bedrock-style pixel icons while a Bedform theme is active.
// (c) 2026 Gage Sorrell. MIT License.

#pragma once

#include "Containers/Array.h"
#include "Containers/UnrealString.h"
#include "Styling/SlateBrush.h"

namespace BedformTheme
{
    class FIconStyles
    {
    public:
        // Swaps in the SVG icons from IconDirectory.
        void Apply(const FString& IconDirectory);
        void Restore();

    private:
        struct FTarget
        {
            FSlateBrush* Brush = nullptr;
            FSlateBrush Original;
            FSlateBrush Replacement;
        };

        void Collect(const FString& IconDirectory);
        void Add(const FSlateBrush* Brush, const FString& File);

        bool bCollected = false;
        bool bApplied = false;
        TArray<FTarget> Targets;
    };
}
