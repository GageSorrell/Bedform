/**
 * Bedrock container frames for the editor's windows while a Bedform theme is active.
 *
 * @module BedformStudio/BedformTheme/Private/BedformWindowStyle
 *
 * @file      BedformWindowStyle.h
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

// Frames the editor's windows in Bedrock's beveled container edge, with its stepped corners cut out of the
// window, while a Bedform theme is active.
// (c) 2026 Gage Sorrell. MIT License.

#pragma once

#include "Containers/Array.h"
#include "Containers/Map.h"
#include "Containers/UnrealString.h"
#include "Delegates/IDelegateInstance.h"
#include "Math/IntPoint.h"
#include "Styling/SlateBrush.h"
#include "Styling/SlateTypes.h"
#include "Templates/SharedPointer.h"

#if PLATFORM_WINDOWS
struct HRGN__;
#endif

class SWindow;
class UTexture2D;

namespace BedformTheme
{
    class FWindowStyles
    {
    public:
        ~FWindowStyles();

        void Apply(bool bLight);
        void Restore();

    private:
        struct FTarget
        {
            FWindowStyle* Style = nullptr;
            FWindowStyle Original;
        };

        // An open window, and whether it draws the shared window border that the frame replaces.
        struct FFrame
        {
            TWeakPtr<SWindow> Window;
            bool bFramed = false;
#if PLATFORM_WINDOWS
            // The window's shape in device pixels, for the size and texel size it was cut for.
            HRGN__* Shape = nullptr;
            FIntPoint Size = FIntPoint::ZeroValue;
            float Texel = 0.f;
#endif
        };

        const FSlateBrush* Prepare(bool bLight);
        void Collect();
        void Tick(float DeltaTime);
        void Visit(const TSharedRef<SWindow>& Window);
        void Release(FFrame& Frame, bool bRestore);

        bool bApplied = false;
        // Painted per theme and bevel colors, since the frame takes the selected tab's bevel.
        TMap<FString, FSlateBrush> Brushes;
        TArray<UTexture2D*> Textures;
        TArray<FTarget> Targets;
        TArray<FFrame> Frames;
        FDelegateHandle PostTick;
    };
}
