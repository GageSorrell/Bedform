/**
 * Bedrock tab styles for the editor's dock tabs while a Bedform theme is active.
 *
 * @module BedformStudio/BedformTheme/Private/BedformTabStyle
 *
 * @file      BedformTabStyle.h
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

// Replaces the editor's dock tab brushes with Bedrock's beveled, stepped tabs, standing on a bordered
// panel edge, while a Bedform theme is active.
// (c) 2026 Gage Sorrell. MIT License.

#pragma once

#include "Containers/Array.h"
#include "Containers/Map.h"
#include "Containers/Ticker.h"
#include "Containers/UnrealString.h"
#include "Math/Color.h"
#include "Styling/SlateBrush.h"
#include "Styling/SlateTypes.h"
#include "Templates/SharedPointer.h"

class SDockTab;
class SVerticalBox;
class SWidget;
class UTexture2D;

namespace BedformTheme
{
    // What a panel edge beneath a tab stack draws from: the selected tab's colors and the stack's tabs.
    struct FTabEdgeState
    {
        FColor Outline;
        FColor Light;
        FColor Body;
        FColor Shadow;
        TArray<TWeakPtr<SDockTab>> Tabs;
    };

    class FTabStyles
    {
    public:
        ~FTabStyles();

        void Apply(bool bLight);
        void Restore();

    private:
        struct FBrushes
        {
            FSlateBrush Normal;
            FSlateBrush Hovered;
            FSlateBrush Foreground;
            FSlateBrush Well;
            FColor Light;
            FColor Body;
            FColor Shadow;
        };

        struct FTarget
        {
            FDockTabStyle* Style = nullptr;
            FDockTabStyle Original;
        };

        // A tab stack whose stock edge strip was swapped for one that opens beneath the selected tab.
        struct FEdge
        {
            TWeakPtr<SWidget> Stack;
            TWeakPtr<SVerticalBox> Box;
            TSharedPtr<SWidget> Strip;
            TSharedPtr<FTabEdgeState> State;
        };

        const FBrushes* Prepare(bool bLight);
        void Collect();
        bool Scan(float DeltaTime);
        void Visit(const TSharedRef<SWidget>& Widget, TArray<TWeakPtr<SDockTab>>& Tabs);
        FTabEdgeState* Replace(const TSharedRef<SWidget>& Stack);
        void RestoreEdges();

        bool bApplied = false;
        // Painted per theme and panel color, since the selected tab takes the panel's color.
        TMap<FString, FBrushes> Brushes;
        TArray<UTexture2D*> Textures;
        TArray<FTarget> Targets;
        TArray<FEdge> Edges;
        // The colors every edge draws in.
        FTabEdgeState EdgeColors;
        FTSTicker::FDelegateHandle Ticker;
    };
}
