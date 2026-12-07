/**
 * Bedrock text field styles for the editor's text boxes and search boxes.
 *
 * @module BedformStudio/BedformTheme/Private/BedformTextBoxStyle
 *
 * @file      BedformTextBoxStyle.h
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

// Replaces the editor's stock text box and search box styles with Bedrock's text field while a Bedform theme
// is active.
// (c) 2026 Gage Sorrell. MIT License.

#pragma once

#include "Containers/Array.h"
#include "Containers/UnrealString.h"
#include "Styling/SlateBrush.h"
#include "Styling/SlateTypes.h"
#include "Templates/SharedPointer.h"

class UTexture2D;

namespace BedformTheme
{
    class FTextBoxStyles
    {
    public:
        // Takes the search glyph and clear cross from IconDirectory.
        void Apply(const FString& IconDirectory);
        void Restore();

    private:
        struct FBoxTarget
        {
            FEditableTextBoxStyle* Style = nullptr;
            FEditableTextBoxStyle Original;
        };

        struct FSearchTarget
        {
            FSearchBoxStyle* Style = nullptr;
            FSlateBrush OriginalGlass;
            FSlateBrush OriginalClear;
        };

        struct FCaretTarget
        {
            FEditableTextStyle* Style = nullptr;
            FSlateBrush OriginalCaret;
        };

        void Prepare(const FString& IconDirectory);
        void Collect();

        bool bPrepared = false;
        bool bPainted = false;
        bool bCollected = false;
        bool bApplied = false;
        FSlateBrush Normal;
        FSlateBrush Hovered;
        FSlateBrush Caret;
        FString GlassFile;
        FString ClearFile;
        TArray<UTexture2D*> Textures;
        TArray<FBoxTarget> Boxes;
        TArray<FSearchTarget> Searches;
        TArray<FCaretTarget> Carets;
    };
}
