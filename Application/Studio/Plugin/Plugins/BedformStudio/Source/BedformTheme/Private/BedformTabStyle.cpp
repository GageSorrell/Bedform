/**
 * Paints Bedrock's tabs and swaps them into the editor's shared dock tab styles.
 *
 * @module BedformStudio/BedformTheme/Private/BedformTabStyle
 *
 * @file      BedformTabStyle.cpp
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

// Paints Bedrock's tabs and swaps them into the editor's shared dock tab styles.
// (c) 2026 Gage Sorrell. MIT License.

#include "BedformTabStyle.h"

#include "BedformPixelArt.h"
#include "Brushes/SlateColorBrush.h"
#include "Framework/Application/SlateApplication.h"
#include "Layout/Children.h"
#include "Rendering/DrawElements.h"
#include "Styling/AppStyle.h"
#include "Styling/ISlateStyle.h"
#include "Styling/StyleColors.h"
#include "Widgets/Docking/SDockTab.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/SLeafWidget.h"
#include "Widgets/SWindow.h"

namespace BedformTheme
{
    namespace
    {
        // Texels of the tab texture, each drawn CrispScale units across.
        constexpr int32 Width = 12;
        constexpr int32 Height = 6;

        // Slate sizes a box brush's slices by its texture's pixels, so each texel is painted this many pixels
        // across to draw CrispScale units across, as the edge beneath the tabs does.
        constexpr int32 TabUpscale = 2;
        static_assert(TabUpscale == CrispScale,
            "Each texel must be painted CrispScale texture pixels across.");

        // The stepped corners and bevels take 4 texels at the top and sides. The sides run to the bottom.
        constexpr float Corner = 4.f;

        // The edge beneath the tabs: a 1-texel outline over a 2-texel highlight.
        constexpr float EdgeTexels = 3.f;

        // Bedrock's container edge, as on the furnace: a 1-texel outline whose top corners step in over three
        // texels, around a body lit 2 texels deep along the top and left and shaded 2 deep along the right.
        // Highlight and shadow meet on a diagonal through the body color. '#' is the outline, 'W' the
        // highlight, 'S' the shadow, 'b' the body and '.' transparent.
        const TCHAR* const TopRows[] = {
            TEXT("...######..."),
            TEXT("..#WWWWWW#.."),
            TEXT(".#WWWWWWbS#."),
            TEXT("#WWWbbbbSSS#"),
            TEXT("#WWbbbbbbSS#")
        };

        const TCHAR* const Middle = TEXT("#WWbbbbbbSS#");

        // Tabs are open at the bottom and stand on the panel's top edge, which is drawn beneath them.
        TArray<FColor> PaintTab(const FBevel& Colors)
        {
            TArray<const TCHAR*> Rows(TopRows, UE_ARRAY_COUNT(TopRows));
            while (Rows.Num() < Height)
            {
                Rows.Add(Middle);
            }

            TArray<FColor> Pixels;
            Pixels.Reserve(Width * Height * TabUpscale * TabUpscale);
            for (int32 Y = 0; Y < Height * TabUpscale; ++Y)
            {
                for (int32 X = 0; X < Width * TabUpscale; ++X)
                {
                    switch (Rows[Y / TabUpscale][X / TabUpscale])
                    {
                    case TEXT('#'): Pixels.Add(Ore::Black); break;
                    case TEXT('W'): Pixels.Add(Colors.Light); break;
                    case TEXT('S'): Pixels.Add(Colors.Shadow); break;
                    case TEXT('b'): Pixels.Add(Colors.Body); break;
                    default: Pixels.Add(Ore::Transparent); break;
                    }
                }
            }
            return Pixels;
        }

        // The panel's top edge beneath a tab stack's tabs. It opens beneath the selected tab, whose outline,
        // highlight, body and shadow run down through it into the panel, as Bedrock's selected tabs do.
        class SBedformTabEdge : public SLeafWidget
        {
        public:
            SLATE_BEGIN_ARGS(SBedformTabEdge) {}
            SLATE_END_ARGS()

            void Construct(const FArguments& Args, const TSharedRef<const FTabEdgeState>& InState)
            {
                State = InState;
                // The selected tab can change or move without this widget changing, so paint every frame.
                ForceVolatile(true);
            }

            FVector2D ComputeDesiredSize(float) const override
            {
                return FVector2D(1.f, EdgeTexels * CrispScale);
            }

            int32 OnPaint(const FPaintArgs& Args, const FGeometry& AllottedGeometry,
                const FSlateRect& Culling, FSlateWindowElementList& OutDrawElements, int32 LayerId,
                const FWidgetStyle& InWidgetStyle, bool bParentEnabled) const override
            {
                static const FSlateColorBrush Solid(FLinearColor::White);
                const FTabEdgeState& Edge = *State;
                const float Texel = CrispScale;
                const float Span = AllottedGeometry.GetLocalSize().X;
                const float Depth = EdgeTexels * Texel;
                const auto Fill = [&](float Left, float Right, float Top, float Bottom, const FColor& Color)
                {
                    Left = FMath::Clamp(Left, 0.f, Span);
                    Right = FMath::Clamp(Right, 0.f, Span);
                    if (Right > Left)
                    {
                        const FSlateLayoutTransform Offset(FVector2f(Left, Top));
                        FSlateDrawElement::MakeBox(OutDrawElements, LayerId,
                            AllottedGeometry.ToPaintGeometry(FVector2f(Right - Left, Bottom - Top), Offset),
                            &Solid, ESlateDrawEffect::None,
                            FLinearColor(Color) * InWidgetStyle.GetColorAndOpacityTint());
                    }
                };
                const auto Closed = [&](float Left, float Right)
                {
                    Fill(Left, Right, 0.f, Texel, Edge.Outline);
                    Fill(Left, Right, Texel, Depth, Edge.Light);
                };

                // The selected tab standing on this edge, found by its painted bounds.
                const FSlateRect Bounds = AllottedGeometry.GetLayoutBoundingRect();
                const float Tolerance = Texel * AllottedGeometry.Scale;
                for (const TWeakPtr<SDockTab>& Weak : Edge.Tabs)
                {
                    const TSharedPtr<SDockTab> Tab = Weak.Pin();
                    if (!Tab || !Tab->IsForeground())
                    {
                        continue;
                    }

                    const FSlateRect Rect = Tab->GetPaintSpaceGeometry().GetLayoutBoundingRect();
                    if (FMath::Abs(Rect.Bottom - Bounds.Top) > Tolerance
                        || Rect.Right <= Bounds.Left || Rect.Left >= Bounds.Right)
                    {
                        continue;
                    }

                    // The tab's outline joins the edge's outline. Its highlight, body and shadow run down
                    // through the edge, and the edge's highlight runs in beneath the tab's outline.
                    const float Left = AllottedGeometry.AbsoluteToLocal(FVector2D(Rect.Left, Rect.Top)).X;
                    const float Right = AllottedGeometry.AbsoluteToLocal(FVector2D(Rect.Right, Rect.Top)).X;
                    Closed(0.f, Left + Texel);
                    Fill(Left + Texel, Left + 3.f * Texel, 0.f, Depth, Edge.Light);
                    Fill(Left + 3.f * Texel, Right - 3.f * Texel, 0.f, Depth, Edge.Body);
                    Fill(Right - 3.f * Texel, Right - Texel, 0.f, Depth, Edge.Shadow);
                    Closed(Right - Texel, Span);
                    return LayerId;
                }

                Closed(0.f, Span);
                return LayerId;
            }

        private:
            TSharedPtr<const FTabEdgeState> State;
        };

        // The child of Parent at Index, if it is a widget of Type.
        TSharedPtr<SWidget> ChildOf(const TSharedPtr<SWidget>& Parent, int32 Index, const FName Type)
        {
            FChildren* Children = Parent ? Parent->GetChildren() : nullptr;
            if (!Children || Children->Num() <= Index)
            {
                return nullptr;
            }

            const TSharedRef<SWidget> Child = Children->GetChildAt(Index);
            return Child->GetType() == Type ? TSharedPtr<SWidget>(Child) : nullptr;
        }
    }

    FTabStyles::~FTabStyles()
    {
        FTSTicker::RemoveTicker(Ticker);
    }

    const FTabStyles::FBrushes* FTabStyles::Prepare(bool bLight)
    {
        // The selected tab is the panel it opens onto.
        const FColor Panel = FStyleColors::Panel.GetSpecifiedColor().ToFColorSRGB();
        const FString Key = FString::Printf(
            TEXT("%s.%s"), bLight ? TEXT("Light") : TEXT("Dark"), *Panel.ToHex());
        if (const FBrushes* Existing = Brushes.Find(Key))
        {
            return Existing;
        }

        // In the light theme, other tabs sit back in a darker gray, as in Bedrock's inventory, where the
        // #C6C6C6 panel's tabs are #8B8B8B. In the dark theme they rise in a lighter gray, as Ore UI's do.
        const FColor Normal = bLight ? Mix(Panel, Ore::Black, 0.3f) : Mix(Panel, Ore::White, 0.12f);
        const FBevel Foreground = PanelBevel(bLight);
        const int32 Count = Textures.Num();
        const auto Paint = [this](const FBevel& Colors)
        {
            const float Slice = Corner * TabUpscale;
            FSlateBrush Brush = MakeCrispBrush(Width * TabUpscale, Height * TabUpscale, PaintTab(Colors),
                FMargin(Slice, Slice, Slice, 0.f), Textures);
            // The brush's size stays in texels, as the stock tab brushes' sizes are.
            Brush.ImageSize = FVector2f(Width * CrispScale, Height * CrispScale);
            return Brush;
        };

        FBrushes Painted;
        Painted.Normal = Paint(MakeBevel(Normal, 0.25f, 0.35f));
        Painted.Hovered = Paint(MakeBevel(Mix(Normal, Ore::White, 0.15f), 0.25f, 0.35f));
        Painted.Foreground = Paint(Foreground);
        // Tab stacks draw this closed edge until their edge is swapped for one that opens beneath the
        // selected tab.
        Painted.Well = MakeCrispBrush(
            1, 3, { Ore::Black, Foreground.Light, Foreground.Light }, FMargin(0.f), Textures);
        Painted.Light = Foreground.Light;
        Painted.Body = Foreground.Body;
        Painted.Shadow = Foreground.Shadow;
        if (Textures.Num() != Count + 4)
        {
            // The textures could not be created. Keep the stock tabs rather than draw blank ones.
            return nullptr;
        }
        return &Brushes.Add(Key, Painted);
    }

    void FTabStyles::Collect()
    {
        // The editor owns these styles and open tabs point into them, so editing them in place restyles tabs.
        const ISlateStyle& App = FAppStyle::Get();
        for (const TCHAR* Name : { TEXT("Docking.Tab"), TEXT("Docking.MajorTab") })
        {
            if (App.HasWidgetStyle<FDockTabStyle>(Name))
            {
                FDockTabStyle& Style = const_cast<FDockTabStyle&>(App.GetWidgetStyle<FDockTabStyle>(Name));
                Targets.Add({ &Style, Style });
            }
        }
    }

    bool FTabStyles::Scan(float)
    {
        if (!FSlateApplication::IsInitialized())
        {
            return true;
        }

        // Tab stacks open with new tabs and windows, so look for new ones and their tabs regularly. Each
        // stack's tabs are inside it, except a window's major tabs, which the window's title bar holds.
        Edges.RemoveAll([](const FEdge& Edge) { return !Edge.Stack.IsValid(); });
        for (const FEdge& Edge : Edges)
        {
            if (Edge.State)
            {
                Edge.State->Tabs.Reset();
            }
        }

        TArray<TWeakPtr<SDockTab>> Loose;
        TArray<TSharedRef<SWindow>> Windows = FSlateApplication::Get().GetTopLevelWindows();
        for (int32 Index = 0; Index < Windows.Num(); ++Index)
        {
            Windows.Append(Windows[Index]->GetChildWindows());
            Visit(Windows[Index], Loose);
        }

        // A stack with no tabs inside it is a major tab stack, which finds its tabs among the title bars'.
        for (const FEdge& Edge : Edges)
        {
            if (Edge.State && Edge.State->Tabs.IsEmpty())
            {
                Edge.State->Tabs = Loose;
            }
        }
        return true;
    }

    void FTabStyles::Visit(const TSharedRef<SWidget>& Widget, TArray<TWeakPtr<SDockTab>>& Tabs)
    {
        static const FName DockTab(TEXT("SDockTab"));
        static const FName TabStack(TEXT("SDockingTabStack"));
        const FName Type = Widget->GetType();
        TArray<TWeakPtr<SDockTab>>* Into = &Tabs;
        if (Type == DockTab)
        {
            Tabs.Add(StaticCastSharedRef<SDockTab>(Widget));
        }
        else if (Type == TabStack)
        {
            // Tabs inside a stack belong to its edge.
            if (FTabEdgeState* State = Replace(Widget))
            {
                Into = &State->Tabs;
            }
        }

        if (FChildren* Children = Widget->GetChildren())
        {
            for (int32 Index = 0; Index < Children->Num(); ++Index)
            {
                Visit(Children->GetChildAt(Index), *Into);
            }
        }
    }

    FTabEdgeState* FTabStyles::Replace(const TSharedRef<SWidget>& Stack)
    {
        const auto Known = [&Stack](const FEdge& Edge) { return Edge.Stack.Pin().Get() == &Stack.Get(); };
        if (const FEdge* Existing = Edges.FindByPredicate(Known))
        {
            return Existing->State.Get();
        }

        // A tab stack is a vertical box whose first slot borders the tab well area, which stacks the tabs
        // over the strip that draws the tab well brush. Stacks laid out otherwise keep their strip.
        const TSharedPtr<SWidget> Outer = ChildOf(Stack, 0, TEXT("SVerticalBox"));
        const TSharedPtr<SWidget> Area = ChildOf(Outer, 0, TEXT("SBorder"));
        const TSharedPtr<SWidget> Inner = ChildOf(Area, 0, TEXT("SVerticalBox"));
        const TSharedPtr<SWidget> Strip = ChildOf(Inner, 1, TEXT("SImage"));
        if (!Strip)
        {
            Edges.Add({ Stack, nullptr, nullptr, nullptr });
            return nullptr;
        }

        const TSharedRef<FTabEdgeState> State = MakeShared<FTabEdgeState>(EdgeColors);
        const TSharedRef<SVerticalBox> Box = StaticCastSharedRef<SVerticalBox>(Inner.ToSharedRef());
        Box->GetSlot(1).AttachWidget(SNew(SBedformTabEdge, State));
        Box->Invalidate(EInvalidateWidgetReason::ChildOrder);
        Edges.Add({ Stack, Box, Strip, State });
        return &State.Get();
    }

    void FTabStyles::RestoreEdges()
    {
        for (const FEdge& Edge : Edges)
        {
            if (const TSharedPtr<SVerticalBox> Box = Edge.Box.Pin(); Box && Edge.Strip)
            {
                Box->GetSlot(1).AttachWidget(Edge.Strip.ToSharedRef());
                Box->Invalidate(EInvalidateWidgetReason::ChildOrder);
            }
        }
        Edges.Reset();
    }

    void FTabStyles::Apply(bool bLight)
    {
        if (Targets.IsEmpty())
        {
            Collect();
        }

        const FBrushes* Painted = Prepare(bLight);
        for (FTarget& Target : Targets)
        {
            *Target.Style = Target.Original;
            Target.Style->SetNormalForegroundColor(FStyleColors::Foreground)
                .SetActiveForegroundColor(FStyleColors::ForegroundHover)
                .SetForegroundForegroundColor(FStyleColors::Foreground)
                .SetHoveredForegroundColor(FStyleColors::ForegroundHover);
            if (Painted)
            {
                Target.Style->SetNormalBrush(Painted->Normal)
                    .SetHoveredBrush(Painted->Hovered)
                    .SetForegroundBrush(Painted->Foreground)
                    .SetTabWellBrush(Painted->Well);
            }
            else
            {
                // Without textures, keep the stock shapes in theme colors. Some stock hover tints bake in a
                // dark value.
                Target.Style->HoveredBrush.TintColor = FStyleColors::Hover;
                Target.Style->ForegroundBrush.TintColor = FStyleColors::Panel;
            }
        }

        if (Painted)
        {
            EdgeColors.Outline = Ore::Black;
            EdgeColors.Light = Painted->Light;
            EdgeColors.Body = Painted->Body;
            EdgeColors.Shadow = Painted->Shadow;
            for (const FEdge& Edge : Edges)
            {
                if (Edge.State)
                {
                    Edge.State->Outline = EdgeColors.Outline;
                    Edge.State->Light = EdgeColors.Light;
                    Edge.State->Body = EdgeColors.Body;
                    Edge.State->Shadow = EdgeColors.Shadow;
                }
            }
            if (!Ticker.IsValid())
            {
                Ticker = FTSTicker::GetCoreTicker().AddTicker(
                    FTickerDelegate::CreateRaw(this, &FTabStyles::Scan), 0.5f);
            }
            Scan(0.f);
        }
        bApplied = true;
    }

    void FTabStyles::Restore()
    {
        if (!bApplied)
        {
            return;
        }

        FTSTicker::RemoveTicker(Ticker);
        Ticker.Reset();
        RestoreEdges();
        for (const FTarget& Target : Targets)
        {
            *Target.Style = Target.Original;
        }
        bApplied = false;
    }
}
