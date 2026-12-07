/**
 * Paints Bedrock's Ore UI buttons and swaps them into the editor's shared button styles.
 *
 * @module BedformStudio/BedformTheme/Private/BedformButtonStyle
 *
 * @file      BedformButtonStyle.cpp
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

// Paints Bedrock's Ore UI buttons and swaps them into the editor's shared button styles.
// (c) 2026 Gage Sorrell. MIT License.

#include "BedformButtonStyle.h"

#include "BedformPixelArt.h"
#include "Brushes/SlateDynamicImageBrush.h"
#include "Styling/AppStyle.h"
#include "Styling/ISlateStyle.h"
#include "ToolWidgetsSlateTypes.h"
#include "ToolWidgetsStyle.h"

namespace BedformTheme
{
    namespace
    {
        // Slate units per Ore UI unit. The editor's pixel fonts draw a texel at about 1.2 units, so a one-unit
        // bevel keeps Bedrock's proportion of bevel to label. Box slices are measured in texels, so each Ore
        // unit is painted as exactly this many texels.
        constexpr int32 Unit = 1;
        // The raised button's face sits this far above the widget's bottom and drops by it when pressed.
        constexpr int32 Lift = 2 * Unit;

        struct FRaisedColors
        {
            FColor Body;
            FColor Light;
            FColor Shadow;
            FColor Border;
        };

        // Three units of fixed slice on each side around two units of stretched body.
        constexpr int32 RaisedWidth = 8 * Unit;
        constexpr int32 RaisedHeight = 12 * Unit;
        const FMargin RaisedSlices(3 * Unit, 5 * Unit);

        // The raised button in button.css: an outline around a face ringed by a highlight, standing on a
        // two-unit shadow. Pressing drops the face onto the shadow and leaves the top two units empty.
        TArray<FColor> PaintRaised(const FRaisedColors& Colors, bool bPressed)
        {
            constexpr int32 Width = RaisedWidth;
            constexpr int32 Height = RaisedHeight;
            const int32 Offset = bPressed ? Lift : 0;
            TArray<FColor> Pixels;
            Pixels.Reserve(Width * Height);
            for (int32 Y = 0; Y < Height; ++Y)
            {
                for (int32 X = 0; X < Width; ++X)
                {
                    const bool bOutline = X < Unit || X >= Width - Unit || Y < Offset + Unit || Y >= Height - Unit;
                    const bool bShadow = !bPressed && Y >= Height - 3 * Unit;
                    const bool bHighlightRow = Y < Offset + 2 * Unit
                        || (Y >= Height - 4 * Unit + Offset && Y < Height - 3 * Unit + Offset);
                    const bool bHighlightSide = (X < 2 * Unit || X >= Width - 2 * Unit)
                        && Y < Height - 3 * Unit + Offset;
                    Pixels.Add(Y < Offset ? Ore::Transparent
                        : bOutline ? Colors.Border
                        : bShadow ? Colors.Shadow
                        : bHighlightRow || bHighlightSide ? Colors.Light
                        : Colors.Body);
                }
            }
            return Pixels;
        }

        // FCategoryDrivenContentBuilderBase, which lays out the Place Actors categories and the mode toolkits'
        // palettes, sizes its toolbar column to 64 units with labels and 44 without.
        struct FColumn
        {
            const TCHAR* Style;
            int32 Width;
        };

        const FColumn Columns[] = {
            { TEXT("CategoryDrivenContentBuilderToolbarWithLabels"), 64 },
            { TEXT("CategoryDrivenContentBuilderToolbarWithoutLabels"), 44 }
        };

        // The column's inset around its buttons. The buttons fill the rest of its width, stacked edge to edge.
        constexpr int32 ColumnInset = 4;

        // A selected toggle tab in tab-button.css: pressed onto its shadow, so the top two units are empty, and
        // ringed by one unit of highlight inside the outline. A 22-unit white indicator sits centered in the
        // bottom highlight row.
        //
        // Slate smooths this texture as it stretches it, which blends the stretched row with the rows beside
        // it across the whole stretched height. The body is three rows deep and only the middle one stretches,
        // so it blends with the body alone and the indicator stays a crisp line.
        constexpr int32 SelectedHeight = 9 * Unit;
        constexpr int32 IndicatorWidth = 22 * Unit;

        // The brush is painted as wide as the button it fills, so the indicator keeps its width. Only the one
        // column at its middle stretches, which is inside the indicator.
        TArray<FColor> PaintSelected(int32 Width, const FColor& Body, const FColor& Light)
        {
            constexpr int32 Height = SelectedHeight;
            const int32 IndicatorStart = (Width - IndicatorWidth) / 2;
            TArray<FColor> Pixels;
            Pixels.Reserve(Width * Height);
            for (int32 Y = 0; Y < Height; ++Y)
            {
                for (int32 X = 0; X < Width; ++X)
                {
                    const bool bOutline = X < Unit || X >= Width - Unit || Y < Lift + Unit || Y >= Height - Unit;
                    const bool bHighlight = X < 2 * Unit || X >= Width - 2 * Unit
                        || Y < Lift + 2 * Unit || Y >= Height - 2 * Unit;
                    const bool bIndicator = Y >= Height - 2 * Unit
                        && X >= IndicatorStart && X < IndicatorStart + IndicatorWidth;
                    Pixels.Add(Y < Lift ? Ore::Transparent
                        : bOutline ? Ore::Gray100
                        : bIndicator ? Ore::White
                        : bHighlight ? Light
                        : Body);
                }
            }
            return Pixels;
        }

        FMargin AddVertical(FMargin Padding, float Top, float Bottom)
        {
            Padding.Top += Top;
            Padding.Bottom += Bottom;
            return Padding;
        }
    }

    void FButtonStyles::Prepare()
    {
        const auto Raised = [this](const TCHAR* Name, const FRaisedColors& Colors, bool bPressed)
        {
            return MakePixelBrush(FString::Printf(TEXT("BedformTheme.Button.%s"), Name),
                RaisedWidth, RaisedHeight, PaintRaised(Colors, bPressed), RaisedSlices, Textures);
        };

        // Both kinds disable alike, to a pale face on a gray shadow.
        const FRaisedColors Disabled{ Ore::Gray30, Ore::Gray30, Ore::Gray40, Ore::Gray50 };

        // The light gray secondary button, which Bedrock uses for every neutral action. It darkens on hover
        // to its pressed body under a brighter highlight.
        Gray.Normal = Raised(TEXT("Gray.Normal"),
            { Ore::Gray30, Mix(Ore::Gray30, Ore::White, 0.4f), Ore::Gray60, Ore::Gray100 }, false);
        Gray.Hovered = Raised(TEXT("Gray.Hovered"),
            { Ore::Gray40, Mix(Ore::Gray10, Ore::White, 0.8f), Ore::Gray60, Ore::Gray100 }, false);
        Gray.Pressed = Raised(TEXT("Gray.Pressed"),
            { Ore::Gray40, Mix(Ore::Gray40, Ore::White, 0.2f), Ore::Transparent, Ore::Gray100 }, true);
        Gray.Disabled = Raised(TEXT("Gray.Disabled"), Disabled, false);

        Green.Normal = Raised(TEXT("Green.Normal"),
            { Ore::Green50, Mix(Ore::Green50, Ore::White, 0.2f), Ore::Green70, Ore::Gray100 }, false);
        // Green darkens on hover to its pressed body, under the hover highlight.
        Green.Hovered = Raised(TEXT("Green.Hovered"),
            { Ore::Green60, Mix(Ore::Green40, Ore::White, 0.2f), Ore::Green70, Ore::Gray100 }, false);
        Green.Pressed = Raised(TEXT("Green.Pressed"),
            { Ore::Green60, Mix(Ore::Green60, Ore::White, 0.1f), Ore::Transparent, Ore::Gray100 }, true);
        Green.Disabled = Raised(TEXT("Green.Disabled"), Disabled, false);

        // Selected categories take the toggle palette's green, lit 10% toward white.
        for (const FColumn& Column : Columns)
        {
            const int32 Width = Column.Width - 2 * ColumnInset;
            Selected.Add(Width, MakePixelBrush(FString::Printf(TEXT("BedformTheme.Button.Selected.%d"), Width),
                Width, SelectedHeight, PaintSelected(Width, Ore::Green50, Mix(Ore::Green50, Ore::White, 0.1f)),
                FMargin(Width / 2, Lift + 3 * Unit, Width - Width / 2 - 1, 3 * Unit), Textures));
        }
    }

    void FButtonStyles::Collect()
    {
        const auto AddButton = [this](::FButtonStyle& Style, bool bPrimary)
        {
            if (!Targets.ContainsByPredicate([&Style](const FTarget& Target) { return Target.Style == &Style; }))
            {
                Targets.Add({ &Style, Style, bPrimary });
            }
        };
        const auto AddText = [this](FTextBlockStyle& Style)
        {
            const auto Same = [&Style](const FTextTarget& Target) { return Target.Style == &Style; };
            if (!TextTargets.ContainsByPredicate(Same))
            {
                TextTargets.Add({ &Style, Style });
            }
        };

        // Widgets hold pointers into these shared styles, so editing them in place restyles open buttons.
        const ISlateStyle& App = FAppStyle::Get();
        for (const TCHAR* Name :
            { TEXT("Button"), TEXT("SecondaryButton"), TEXT("EditorUtilityButton"), TEXT("PrimaryButton") })
        {
            if (App.HasWidgetStyle<::FButtonStyle>(Name))
            {
                AddButton(const_cast<::FButtonStyle&>(App.GetWidgetStyle<::FButtonStyle>(Name)),
                    FCString::Strcmp(Name, TEXT("PrimaryButton")) == 0);
            }
        }
        if (App.HasWidgetStyle<FTextBlockStyle>("PrimaryButtonText"))
        {
            AddText(const_cast<FTextBlockStyle&>(App.GetWidgetStyle<FTextBlockStyle>("PrimaryButtonText")));
        }

        // SActionButton, SPositiveActionButton and SPrimaryButton copy the stock styles into their own.
        const ISlateStyle& Tools = UE::ToolWidgets::FToolWidgetsStyle::Get();
        for (const TCHAR* Name : { TEXT("ActionButton"), TEXT("PositiveActionButton"),
            TEXT("NegativeActionButton.Warning"), TEXT("NegativeActionButton.Error"), TEXT("PrimaryButton") })
        {
            if (Tools.HasWidgetStyle<FActionButtonStyle>(Name))
            {
                FActionButtonStyle& Action =
                    const_cast<FActionButtonStyle&>(Tools.GetWidgetStyle<FActionButtonStyle>(Name));
                const bool bPrimary = FCString::Strcmp(Name, TEXT("PrimaryButton")) == 0;
                AddButton(Action.ButtonStyle, bPrimary);
                if (bPrimary)
                {
                    AddText(Action.TextBlockStyle);
                }
            }
        }

        // Toolbar buttons point into these styles' toggle button style, so editing it restyles open columns.
        for (const FColumn& Column : Columns)
        {
            if (App.HasWidgetStyle<FToolBarStyle>(Column.Style))
            {
                FToolBarStyle& Style = const_cast<FToolBarStyle&>(App.GetWidgetStyle<FToolBarStyle>(Column.Style));
                ToolBars.Add({ &Style, Style, Column.Width - 2 * ColumnInset });
            }
        }
    }

    void FButtonStyles::Apply()
    {
        if (!bPrepared)
        {
            Prepare();
            if (Textures.Num() != 8 + static_cast<int32>(UE_ARRAY_COUNT(Columns)))
            {
                // Slate could not create the textures. Keep the stock buttons rather than draw blank ones.
                Textures.Reset();
                return;
            }
            Collect();
            bPrepared = true;
        }

        // Gray buttons carry dark labels and green ones white, as in button.css.
        const FSlateColor GrayLabel{ FLinearColor(Ore::Gray100) };
        const FSlateColor GreenLabel{ FLinearColor(Ore::White) };
        const FSlateColor DisabledLabel{ FLinearColor(Ore::Gray70) };
        for (FTarget& Target : Targets)
        {
            const FBrushes& Brushes = Target.bPrimary ? Green : Gray;
            const FSlateColor& Label = Target.bPrimary ? GreenLabel : GrayLabel;
            // Labels center on the face and ride it down when pressed.
            const FMargin& Padding = Target.Original.NormalPadding;
            *Target.Style = Target.Original;
            Target.Style->SetNormal(Brushes.Normal)
                .SetHovered(Brushes.Hovered)
                .SetPressed(Brushes.Pressed)
                .SetDisabled(Brushes.Disabled)
                .SetNormalForeground(Label)
                .SetHoveredForeground(Label)
                .SetPressedForeground(Label)
                .SetDisabledForeground(DisabledLabel)
                .SetNormalPadding(AddVertical(Padding, 0.f, Lift))
                .SetPressedPadding(AddVertical(Padding, Lift, 0.f));
        }

        // Green labels cast a shadow down and right in the body darkened by 30%. The heading font's shadow
        // falls two of its texels, a tenth of an em.
        for (FTextTarget& Target : TextTargets)
        {
            const float Pixels = Target.Original.Font.Size * 96.f / 72.f;
            *Target.Style = Target.Original;
            Target.Style->SetShadowOffset(FVector2f(FMath::Max(1.f, FMath::RoundToFloat(Pixels * 0.1f))))
                .SetShadowColorAndOpacity(FLinearColor(Mix(Ore::Green50, Ore::Black, 0.3f)));
        }

        // Category columns act as Bedrock's toggle tabs: gray buttons with dark labels, stacked edge to edge,
        // that press down into a green selected button with a white label and indicator. A toggle button has
        // one content padding for every state, so labels center on the whole button, a unit below the raised
        // face and a unit above the pressed one.
        for (FToolBarTarget& Target : ToolBars)
        {
            const FSlateBrush& Chosen = Selected.FindChecked(Target.Width);
            *Target.Style = Target.Original;
            Target.Style->SetBackgroundPadding(FMargin(ColumnInset))
                .SetButtonPadding(FMargin(0.f));
            Target.Style->ToggleButton.SetUncheckedImage(Gray.Normal)
                .SetUncheckedHoveredImage(Gray.Hovered)
                .SetUncheckedPressedImage(Gray.Pressed)
                .SetCheckedImage(Chosen)
                .SetCheckedHoveredImage(Chosen)
                .SetCheckedPressedImage(Chosen)
                .SetForegroundColor(GrayLabel)
                .SetHoveredForegroundColor(GrayLabel)
                .SetPressedForegroundColor(GrayLabel)
                .SetCheckedForegroundColor(GreenLabel)
                .SetCheckedHoveredForegroundColor(GreenLabel)
                .SetCheckedPressedForegroundColor(GreenLabel)
                .SetPadding(FMargin(0.f));
            // The overflow button, shown when the column is too short for every category, is a gray button.
            Target.Style->ButtonStyle.SetNormal(Gray.Normal)
                .SetHovered(Gray.Hovered)
                .SetPressed(Gray.Pressed)
                .SetDisabled(Gray.Disabled)
                .SetNormalForeground(GrayLabel)
                .SetHoveredForeground(GrayLabel)
                .SetPressedForeground(GrayLabel)
                .SetDisabledForeground(DisabledLabel);
        }
        bApplied = true;
    }

    void FButtonStyles::Restore()
    {
        if (!bApplied)
        {
            return;
        }

        for (const FTarget& Target : Targets)
        {
            *Target.Style = Target.Original;
        }
        for (const FTextTarget& Target : TextTargets)
        {
            *Target.Style = Target.Original;
        }
        for (const FToolBarTarget& Target : ToolBars)
        {
            *Target.Style = Target.Original;
        }
        bApplied = false;
    }
}
