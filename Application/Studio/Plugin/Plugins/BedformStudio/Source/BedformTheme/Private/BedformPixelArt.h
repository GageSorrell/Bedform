/**
 * Ore UI colors and helpers for painting Bedrock's pixel-art widget brushes.
 *
 * @module BedformStudio/BedformTheme/Private/BedformPixelArt
 *
 * @file      BedformPixelArt.h
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

// Ore UI colors and helpers for painting Bedrock's pixel-art widget brushes.
// (c) 2026 Gage Sorrell. MIT License.

#pragma once

#include "Containers/Array.h"
#include "Containers/UnrealString.h"
#include "Layout/Margin.h"
#include "Math/Color.h"
#include "Styling/SlateBrush.h"
#include "Templates/SharedPointer.h"

struct FSlateDynamicImageBrush;
class UTexture2D;

namespace BedformTheme
{
    // Ore UI tokens from Package/BedformUI/Source/core/styles/tokens.css.
    namespace Ore
    {
        inline const FColor Black(0x00, 0x00, 0x00);
        inline const FColor White(0xFF, 0xFF, 0xFF);
        inline const FColor Gray10(0xF4, 0xF6, 0xF9);
        inline const FColor Gray30(0xD0, 0xD1, 0xD4);
        inline const FColor Gray40(0xB1, 0xB2, 0xB5);
        inline const FColor Gray50(0x8C, 0x8D, 0x90);
        inline const FColor Gray60(0x58, 0x58, 0x5A);
        inline const FColor Gray70(0x48, 0x49, 0x4A);
        inline const FColor Gray100(0x1E, 0x1E, 0x1F);
        inline const FColor Green40(0x52, 0xA5, 0x35);
        inline const FColor Green50(0x3C, 0x85, 0x27);
        inline const FColor Green60(0x2A, 0x64, 0x1C);
        inline const FColor Green70(0x1D, 0x4D, 0x13);
        inline const FColor Transparent(0x00, 0x00, 0x00, 0x00);
    }

    // Mixes two colors as CSS color-mix(in srgb, A, B Weight) does.
    FColor Mix(const FColor& A, const FColor& B, float Weight);

    // A raised surface's colors: its body, the highlight along its top and left, and the shadow along its
    // bottom and right.
    struct FBevel
    {
        FColor Body;
        FColor Light;
        FColor Shadow;
    };

    // Lights Body toward white by Lighten and shades it toward black by Darken.
    FBevel MakeBevel(const FColor& Body, float Lighten, float Darken);

    // Bedrock's container edge on the current theme's panel color, shared by the selected tab and the window
    // frames. On the light #C6C6C6 panel it is lit white and shaded #555555, as Bedrock's containers are.
    FBevel PanelBevel(bool bLight);

    // Uploads sRGB pixels as a box brush whose slices are given in texels. The texture is added to Textures,
    // which must outlive every style that copies the brush. Returns an empty brush if Slate cannot create it.
    FSlateBrush MakePixelBrush(const FString& Name, int32 Width, int32 Height, const TArray<FColor>& Pixels,
        const FMargin& Slices, TArray<TSharedPtr<FSlateDynamicImageBrush>>& Textures);

    // Slate units per texel of a crisp brush. Bedrock draws its pixel art 3 screen pixels to the texel, which
    // is 2 Slate units at the editor's usual 150% scale.
    inline constexpr float CrispScale = 2.f;

    // Uploads sRGB pixels as a box brush that Slate samples without smoothing, so each texel stays a sharp
    // square CrispScale units across. Slices are given in texels. The texture is added to Textures and kept
    // alive for the rest of the session. Returns an empty brush if the texture cannot be created.
    FSlateBrush MakeCrispBrush(int32 Width, int32 Height, const TArray<FColor>& Pixels, const FMargin& Slices,
        TArray<UTexture2D*>& Textures);
}
