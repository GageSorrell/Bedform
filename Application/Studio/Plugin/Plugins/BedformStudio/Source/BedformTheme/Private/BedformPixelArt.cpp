/**
 * Mixes Ore UI colors and uploads pixel-art textures as sliced Slate brushes.
 *
 * @module BedformStudio/BedformTheme/Private/BedformPixelArt
 *
 * @file      BedformPixelArt.cpp
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

// Mixes Ore UI colors and uploads pixel-art textures as sliced Slate brushes.
// (c) 2026 Gage Sorrell. MIT License.

#include "BedformPixelArt.h"

#include "Brushes/SlateDynamicImageBrush.h"
#include "Brushes/SlateImageBrush.h"
#include "Engine/Texture2D.h"
#include "Styling/StyleColors.h"

namespace BedformTheme
{
    FColor Mix(const FColor& A, const FColor& B, float Weight)
    {
        const auto Channel = [Weight](int32 From, int32 To)
        {
            return static_cast<uint8>(FMath::RoundToInt(From + (To - From) * Weight));
        };
        return FColor(Channel(A.R, B.R), Channel(A.G, B.G), Channel(A.B, B.B), Channel(A.A, B.A));
    }

    FBevel MakeBevel(const FColor& Body, float Lighten, float Darken)
    {
        return { Body, Mix(Body, Ore::White, Lighten), Mix(Body, Ore::Black, Darken) };
    }

    FBevel PanelBevel(bool bLight)
    {
        const FColor Panel = FStyleColors::Panel.GetSpecifiedColor().ToFColorSRGB();
        return bLight ? MakeBevel(Panel, 1.f, 0.57f) : MakeBevel(Panel, 0.15f, 0.4f);
    }

    FSlateBrush MakePixelBrush(const FString& Name, int32 Width, int32 Height, const TArray<FColor>& Pixels,
        const FMargin& Slices, TArray<TSharedPtr<FSlateDynamicImageBrush>>& Textures)
    {
        TArray<uint8> Bytes;
        Bytes.Reserve(Pixels.Num() * 4);
        for (const FColor& Pixel : Pixels)
        {
            // Slate's dynamic textures are BGRA8 in sRGB.
            Bytes.Append({ Pixel.B, Pixel.G, Pixel.R, Pixel.A });
        }

        const TSharedPtr<FSlateDynamicImageBrush> Texture = FSlateDynamicImageBrush::CreateWithImageData(
            FName(*Name), FVector2f(static_cast<float>(Width), static_cast<float>(Height)), Bytes);
        if (!Texture)
        {
            return FSlateBrush();
        }

        // Styles that copy this brush find the texture by name, so it must stay alive.
        Textures.Add(Texture);
        FSlateBrush Brush = *Texture;
        Brush.DrawAs = ESlateBrushDrawType::Box;
        Brush.Margin = FMargin(
            Slices.Left / Width, Slices.Top / Height, Slices.Right / Width, Slices.Bottom / Height);
        return Brush;
    }

    FSlateBrush MakeCrispBrush(int32 Width, int32 Height, const TArray<FColor>& Pixels, const FMargin& Slices,
        TArray<UTexture2D*>& Textures)
    {
        TArray64<uint8> Bytes;
        Bytes.Reserve(Pixels.Num() * 4);
        for (const FColor& Pixel : Pixels)
        {
            Bytes.Append({ Pixel.B, Pixel.G, Pixel.R, Pixel.A });
        }

        UTexture2D* Texture = UTexture2D::CreateTransient(Width, Height, PF_B8G8R8A8, NAME_None, Bytes);
        if (!Texture)
        {
            return FSlateBrush();
        }

        // Slate samples a texture object with its own filter, and every other image with smoothing.
        Texture->Filter = TF_Nearest;
        Texture->SRGB = true;
        Texture->NeverStream = true;
        Texture->UpdateResource();
        // Styles that copy the brush hold no reference to the texture, so keep it from being collected.
        Texture->AddToRoot();
        Textures.Add(Texture);

        FSlateBrush Brush = FSlateImageBrush(Texture, FVector2f(Width * CrispScale, Height * CrispScale));
        Brush.DrawAs = ESlateBrushDrawType::Box;
        Brush.Margin = FMargin(
            Slices.Left / Width, Slices.Top / Height, Slices.Right / Width, Slices.Bottom / Height);
        return Brush;
    }
}
