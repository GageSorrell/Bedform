/**
 * Paints Bedrock's container frame into the editor's shared window style and cuts its corners from windows.
 *
 * @module BedformStudio/BedformTheme/Private/BedformWindowStyle
 *
 * @file      BedformWindowStyle.cpp
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

// Paints Bedrock's container frame into the editor's shared window style and cuts its corners from windows.
// (c) 2026 Gage Sorrell. MIT License.

#include "BedformWindowStyle.h"

#include "BedformPixelArt.h"
#include "Brushes/SlateNoResource.h"
#include "Framework/Application/SlateApplication.h"
#include "Layout/Children.h"
#include "Styling/AppStyle.h"
#include "Styling/CoreStyle.h"
#include "Styling/ISlateStyle.h"
#include "Templates/Function.h"
#include "Widgets/Images/SImage.h"
#include "Widgets/SOverlay.h"
#include "Widgets/SWindow.h"

#if PLATFORM_WINDOWS
#include "Windows/WindowsHWrapper.h"
#include "Windows/WindowsWindow.h"
#endif

namespace BedformTheme
{
    namespace
    {
        // Texels of the frame: 4-texel corners around one stretched texel.
        constexpr int32 FrameSize = 9;
        constexpr int32 FrameCorner = 4;

        // Texture pixels per texel. Slate sizes a box brush's slices by its texture's pixels, one unit each,
        // so each texel is painted this many pixels across to draw CrispScale units across.
        constexpr int32 Upscale = 2;
        static_assert(Upscale == CrispScale, "Each texel must be painted CrispScale texture pixels across.");

        // The frame is a 1-texel outline around a 2-texel bevel. Window content starts inside it.
        constexpr float FrameTexels = 3.f;

        // Bedrock's container frame, as on the crafting table: a 1-texel outline whose top and bottom-left
        // corners step in over three texels and whose bottom-right corner steps in over two. Inside it, the
        // body is lit 2 texels deep along the top and left and shaded 2 deep along the bottom and right, and
        // each bevel rounds its inner corner by a texel. '#' is the outline, 'W' the highlight, 'S' the
        // shadow and '.' transparent. Outside the outline the window's shape cuts the texels away, and inside
        // it the window's own background shows through as the body.
        const TCHAR* const FramePattern[FrameSize] = {
            TEXT("...###..."),
            TEXT("..#WWW#.."),
            TEXT(".#WWWW.#."),
            TEXT("#WWW..SS#"),
            TEXT("#WW...SS#"),
            TEXT("#WW..SSS#"),
            TEXT(".#SSSSSS#"),
            TEXT("..#SSSS#."),
            TEXT("...####..")
        };

        TArray<FColor> PaintFrame(const FBevel& Colors)
        {
            constexpr int32 Span = FrameSize * Upscale;
            TArray<FColor> Pixels;
            Pixels.Reserve(Span * Span);
            for (int32 Y = 0; Y < Span; ++Y)
            {
                for (int32 X = 0; X < Span; ++X)
                {
                    switch (FramePattern[Y / Upscale][X / Upscale])
                    {
                    case TEXT('#'): Pixels.Add(Ore::Black); break;
                    case TEXT('W'): Pixels.Add(Colors.Light); break;
                    case TEXT('S'): Pixels.Add(Colors.Shadow); break;
                    default: Pixels.Add(Ore::Transparent); break;
                    }
                }
            }
            return Pixels;
        }

        // Reads the brush an image draws, which SImage keeps to itself and its subclasses.
        struct FImageBrush : SImage
        {
            static const FSlateBrush* Of(const SImage& Image)
            {
                return (Image.*(&FImageBrush::GetImageAttribute))().Get();
            }
        };

        // Tests whether a brush is the border of one of the targeted window styles.
        template <typename Target>
        auto IsBorderOf(const TArray<Target>& Targets)
        {
            return [&Targets](const FSlateBrush* Brush)
            {
                return Targets.ContainsByPredicate(
                    [Brush](const Target& Each) { return &Each.Style->BorderBrush == Brush; });
            };
        }

        // The slot of Window's own overlay that holds its content, if Window draws a border that IsBorder
        // accepts.
        SOverlay::FOverlaySlot* FindContent(const TSharedRef<SWindow>& Window,
            const TFunctionRef<bool(const FSlateBrush*)> IsBorder)
        {
            static const FName Overlay(TEXT("SOverlay"));
            static const FName Image(TEXT("SImage"));
            FChildren* Children = Window->GetChildren();
            if (!Children || Children->Num() != 1 || Children->GetChildAt(0)->GetType() != Overlay)
            {
                return nullptr;
            }

            // Windows that draw their own border stack its background, border, outline, content and pop-up
            // layers in one overlay. Other windows have no border to frame.
            FChildren* Layers = Children->GetChildAt(0)->GetChildren();
            if (!Layers || Layers->Num() != 5 || Layers->GetChildAt(1)->GetType() != Image
                || !IsBorder(FImageBrush::Of(StaticCastSharedRef<SImage>(Layers->GetChildAt(1)).Get())))
            {
                return nullptr;
            }
            return &const_cast<SOverlay::FOverlaySlot&>(
                static_cast<const SOverlay::FOverlaySlot&>(Layers->GetSlotAt(3)));
        }

        // Whether the window is shown at its own size with its frame visible, not maximized, minimized or
        // fullscreen.
        bool IsFramedNow(const SWindow& Window)
        {
            const TSharedPtr<const FGenericWindow> Native = Window.GetNativeWindow();
            return Native && !Native->IsMaximized() && !Native->IsMinimized()
                && Native->GetWindowMode() == EWindowMode::Windowed;
        }

        // Keeps a framed window's content clear of the frame. Maximized windows show no frame and keep the
        // stock inset, which hides the oversized border Windows gives them.
        TAttribute<FMargin> FramedPadding(const TSharedRef<SWindow>& Window)
        {
            return TAttribute<FMargin>::CreateLambda([Weak = TWeakPtr<SWindow>(Window)]
            {
                const TSharedPtr<SWindow> Pinned = Weak.Pin();
                if (!Pinned)
                {
                    return FMargin();
                }
                return IsFramedNow(*Pinned)
                    ? FMargin(FrameTexels * CrispScale)
                    : Pinned->GetWindowBorderSize();
            });
        }

#if PLATFORM_WINDOWS
        // The frame's opaque shape in device pixels, for a window Extent pixels in size whose texels are
        // Texel pixels across. Each row of the pattern keeps the span between its first and last opaque
        // texel.
        HRGN MakeShape(const FIntPoint& Extent, float Texel)
        {
            // Where Slate draws a texel edge at a fractional scale, as measured in the editor: counted in from
            // the near edge, at the first pixel that starts on or past it, and counted in from the far edge,
            // at the first pixel whose center does. Pixels can meet edges exactly, as at 2.5 pixels to the
            // texel, so the tolerance keeps rounding error from moving the cut a pixel.
            constexpr float Tolerance = 1e-3f;
            const auto Near = [Texel](int32 Texels)
            {
                return FMath::CeilToInt(Texels * Texel - Tolerance);
            };
            const auto Far = [Texel](int32 Extent, int32 Texels)
            {
                return Extent - FMath::FloorToInt(Texels * Texel + 0.5f + Tolerance);
            };

            HRGN Shape = ::CreateRectRgn(0, 0, 0, 0);
            for (int32 Row = 0; Row < FrameSize; ++Row)
            {
                int32 Left = 0;
                while (FramePattern[Row][Left] == TEXT('.'))
                {
                    ++Left;
                }

                int32 Right = 0;
                while (FramePattern[Row][FrameSize - 1 - Right] == TEXT('.'))
                {
                    ++Right;
                }

                // Corner rows are a texel tall. The middle row stretches between the top and bottom corners.
                const int32 Upper = Row <= FrameCorner ? Near(Row) : Far(Extent.Y, FrameSize - Row);
                const int32 Lower = Row < FrameCorner ? Near(Row + 1) : Far(Extent.Y, FrameSize - 1 - Row);
                const HRGN Band = ::CreateRectRgn(Near(Left), Upper, Far(Extent.X, Right), Lower);
                ::CombineRgn(Shape, Shape, Band, RGN_OR);
                ::DeleteObject(Band);
            }
            return Shape;
        }
#endif
    }

    FWindowStyles::~FWindowStyles()
    {
        Restore();
    }

    const FSlateBrush* FWindowStyles::Prepare(bool bLight)
    {
        const FBevel Colors = PanelBevel(bLight);
        const FString Key = FString::Printf(TEXT("%s.%s.%s"),
            bLight ? TEXT("Light") : TEXT("Dark"), *Colors.Light.ToHex(), *Colors.Shadow.ToHex());
        if (const FSlateBrush* Existing = Brushes.Find(Key))
        {
            return Existing;
        }

        const int32 Count = Textures.Num();
        constexpr int32 Span = FrameSize * Upscale;
        const FSlateBrush Painted = MakeCrispBrush(
            Span, Span, PaintFrame(Colors), FMargin(static_cast<float>(FrameCorner * Upscale)), Textures);
        if (Textures.Num() != Count + 1)
        {
            // The texture could not be created. Keep the stock frame rather than draw a blank one.
            return nullptr;
        }
        return &Brushes.Add(Key, Painted);
    }

    void FWindowStyles::Collect()
    {
        // Windows point into the editor's shared window style, so editing it in place restyles open windows.
        for (const ISlateStyle* Set : { &FCoreStyle::Get(), &FAppStyle::Get() })
        {
            if (!Set->HasWidgetStyle<FWindowStyle>("Window"))
            {
                continue;
            }

            FWindowStyle& Style = const_cast<FWindowStyle&>(Set->GetWidgetStyle<FWindowStyle>("Window"));
            const auto Same = [&Style](const FTarget& Target) { return Target.Style == &Style; };
            if (!Targets.ContainsByPredicate(Same))
            {
                Targets.Add({ &Style, Style });
            }
        }
    }

    void FWindowStyles::Tick(float)
    {
        // Windows open at any time, and the editor reshapes a window whenever it is resized or restored, so
        // check every window after each Slate tick.
        TArray<TSharedRef<SWindow>> Windows = FSlateApplication::Get().GetTopLevelWindows();
        for (int32 Index = 0; Index < Windows.Num(); ++Index)
        {
            Windows.Append(Windows[Index]->GetChildWindows());
            Visit(Windows[Index]);
        }

        for (int32 Index = Frames.Num() - 1; Index >= 0; --Index)
        {
            if (!Frames[Index].Window.IsValid())
            {
                Release(Frames[Index], false);
                Frames.RemoveAtSwap(Index);
            }
        }
    }

    void FWindowStyles::Visit(const TSharedRef<SWindow>& Window)
    {
        FFrame* Frame = Frames.FindByPredicate(
            [&Window](const FFrame& Existing) { return Existing.Window.HasSameObject(&Window.Get()); });
        if (!Frame)
        {
            Frame = &Frames.AddDefaulted_GetRef();
            Frame->Window = Window;
            if (SOverlay::FOverlaySlot* Content = FindContent(Window, IsBorderOf(Targets)))
            {
                // A window copies its content inset from the style when it opens, so set it on the window.
                Content->SetPadding(FramedPadding(Window));
                Frame->bFramed = true;
            }
        }

#if PLATFORM_WINDOWS
        if (!Frame->bFramed || !IsFramedNow(*Window))
        {
            return;
        }

        const HWND Handle = static_cast<HWND>(Window->GetNativeWindow()->GetOSWindowHandle());
        RECT Bounds;
        if (!Handle || !::GetWindowRect(Handle, &Bounds))
        {
            return;
        }

        const FIntPoint Extent(Bounds.right - Bounds.left, Bounds.bottom - Bounds.top);
        const float Texel
            = CrispScale * Window->GetDPIScaleFactor() * FSlateApplication::Get().GetApplicationScale();
        if (Extent.X < FrameSize * Texel || Extent.Y < FrameSize * Texel)
        {
            return;
        }

        if (!Frame->Shape || Frame->Size != Extent || Frame->Texel != Texel)
        {
            if (Frame->Shape)
            {
                ::DeleteObject(Frame->Shape);
            }
            Frame->Shape = MakeShape(Extent, Texel);
            Frame->Size = Extent;
            Frame->Texel = Texel;
        }

        const HRGN Current = ::CreateRectRgn(0, 0, 0, 0);
        const bool bShaped = ::GetWindowRgn(Handle, Current) != ERROR && ::EqualRgn(Current, Frame->Shape);
        ::DeleteObject(Current);
        if (!bShaped)
        {
            // Windows owns a region once it is set, so give it a copy of the cached shape.
            const HRGN Copy = ::CreateRectRgn(0, 0, 0, 0);
            ::CombineRgn(Copy, Frame->Shape, nullptr, RGN_COPY);
            if (!::SetWindowRgn(Handle, Copy, true))
            {
                ::DeleteObject(Copy);
            }
        }
#endif
    }

    void FWindowStyles::Release(FFrame& Frame, bool bRestore)
    {
        const TSharedPtr<SWindow> Window = Frame.Window.Pin();
        if (bRestore && Window && Frame.bFramed)
        {
            if (SOverlay::FOverlaySlot* Content = FindContent(Window.ToSharedRef(), IsBorderOf(Targets)))
            {
                // As SWindow binds it.
                Content->SetPadding(TAttribute<FMargin>::Create(TAttribute<FMargin>::FGetter::CreateSP(
                    Window.ToSharedRef(), &SWindow::GetWindowBorderSize, false)));
            }
        }

#if PLATFORM_WINDOWS
        if (bRestore && Window && Frame.Shape && IsFramedNow(*Window))
        {
            // Let the window cut its stock shape again, from its client size as it does when resized.
            FWindowsWindow& Native = static_cast<FWindowsWindow&>(*Window->GetNativeWindow());
            RECT Client;
            if (::GetClientRect(Native.GetHWnd(), &Client))
            {
                Native.AdjustWindowRegion(Client.right - Client.left, Client.bottom - Client.top);
            }
        }

        if (Frame.Shape)
        {
            ::DeleteObject(Frame.Shape);
            Frame.Shape = nullptr;
        }
#endif
    }

    void FWindowStyles::Apply(bool bLight)
    {
        if (Targets.IsEmpty())
        {
            Collect();
        }

        const FSlateBrush* Painted = Prepare(bLight);
        if (!Painted)
        {
            Restore();
            return;
        }

        for (FTarget& Target : Targets)
        {
            *Target.Style = Target.Original;
            // The frame replaces the stock border and its rounded outline, and cuts its own corners.
            Target.Style->SetBorderBrush(*Painted)
                .SetOutlineBrush(FSlateNoResource())
                .SetCornerRadius(0);
        }

        if (!PostTick.IsValid() && FSlateApplication::IsInitialized())
        {
            PostTick = FSlateApplication::Get().OnPostTick().AddRaw(this, &FWindowStyles::Tick);
            Tick(0.f);
        }
        bApplied = true;
    }

    void FWindowStyles::Restore()
    {
        if (!bApplied)
        {
            return;
        }

        if (PostTick.IsValid() && FSlateApplication::IsInitialized())
        {
            FSlateApplication::Get().OnPostTick().Remove(PostTick);
        }
        PostTick.Reset();

        const bool bSlate = FSlateApplication::IsInitialized();
        for (FFrame& Frame : Frames)
        {
            Release(Frame, bSlate);
        }
        Frames.Reset();

        for (const FTarget& Target : Targets)
        {
            *Target.Style = Target.Original;
        }
        bApplied = false;
    }
}
