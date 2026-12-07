/**
 * Paints Bedrock's text field and swaps it into the editor's stock text box and search box styles.
 *
 * @module BedformStudio/BedformTheme/Private/BedformTextBoxStyle
 *
 * @file      BedformTextBoxStyle.cpp
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

// Paints Bedrock's text field and swaps it into the editor's stock text box and search box styles.
// (c) 2026 Gage Sorrell. MIT License.

#include "BedformTextBoxStyle.h"

#include "BedformPixelArt.h"
#include "Brushes/SlateImageBrush.h"
#include "Misc/Paths.h"
#include "Styling/AppStyle.h"
#include "Styling/ISlateStyle.h"
#include "Styling/SlateStyle.h"

namespace BedformTheme
{
    namespace
    {
        // Bedrock's text field, as in the game's search fields.
        const FColor Shadow(0x46, 0x44, 0x46);
        const FColor Well(0x5E, 0x5E, 0x5E);
        const FColor Lit(0xB2, 0xB2, 0xB2);
        const FColor Glyph(0xC6, 0xC6, 0xC6);
        const FColor CaretGreen(0x00, 0xFF, 0x00);

        // FSlateStyleSet keeps its widget styles and parent protected. A derived class may form pointers to
        // them, and those pointers apply to any style set. It is never constructed.
        struct FStyleSetAccess : FSlateStyleSet
        {
            FStyleSetAccess() = delete;

            static TMap<FName, TSharedRef<FSlateWidgetStyle>>& WidgetStyles(const FSlateStyleSet& Set)
            {
                return const_cast<FSlateStyleSet&>(Set).*(&FStyleSetAccess::WidgetStyleValues);
            }

            static const ISlateStyle* Parent(const FSlateStyleSet& Set)
            {
                return (Set.*(&FStyleSetAccess::GetParentStyle))();
            }
        };

        // A 1-texel outline around the well, which is shaded along its top and lit along its bottom.
        TArray<FColor> PaintField(const FColor& Outline)
        {
            return {
                Outline, Outline, Outline, Outline,
                Outline, Shadow, Shadow, Outline,
                Outline, Well, Well, Outline,
                Outline, Lit, Lit, Outline,
                Outline, Outline, Outline, Outline
            };
        }
    }

    void FTextBoxStyles::Prepare(const FString& IconDirectory)
    {
        // The outline is black at rest and white while the field is hovered or focused.
        const FMargin Slices(1.f, 2.f, 1.f, 2.f);
        Normal = MakeCrispBrush(4, 5, PaintField(Ore::Black), Slices, Textures);
        Hovered = MakeCrispBrush(4, 5, PaintField(Ore::White), Slices, Textures);
        // Slate draws the caret in the text's color, so the caret's own texture carries the green.
        Caret = MakeCrispBrush(1, 1, { CaretGreen }, FMargin(0.f), Textures);
        bPainted = Textures.Num() == 3;

        GlassFile = IconDirectory / TEXT("Search.svg");
        ClearFile = IconDirectory / TEXT("SearchClear.svg");
        GlassFile = FPaths::FileExists(GlassFile) ? GlassFile : FString();
        ClearFile = FPaths::FileExists(ClearFile) ? ClearFile : FString();
        bPrepared = true;
    }

    void FTextBoxStyles::Collect()
    {
        // The editor's style set falls back to the core style set, and between them they hold every stock
        // text box style, including the copies inside search boxes and inline editable text.
        TArray<const FSlateStyleSet*> Sets;
        for (const ISlateStyle* Style = &FAppStyle::Get(); Style; )
        {
            const FSlateStyleSet* Set = static_cast<const FSlateStyleSet*>(Style);
            if (Sets.Contains(Set))
            {
                break;
            }
            Sets.Add(Set);
            Style = FStyleSetAccess::Parent(*Set);
        }

        // Only restyle fields that still wear a stock text box's background, so specialized fields, such as
        // graph node titles, keep their own look.
        const ISlateStyle& App = FAppStyle::Get();
        TArray<FSlateBrush> Stock;
        const FName TextBoxName(TEXT("NormalEditableTextBox"));
        const FName SearchBoxName(TEXT("SearchBox"));
        if (App.HasWidgetStyle<FEditableTextBoxStyle>(TextBoxName))
        {
            Stock.Add(App.GetWidgetStyle<FEditableTextBoxStyle>(TextBoxName).BackgroundImageNormal);
        }
        if (App.HasWidgetStyle<FSearchBoxStyle>(SearchBoxName))
        {
            Stock.Add(App.GetWidgetStyle<FSearchBoxStyle>(SearchBoxName).TextBoxStyle.BackgroundImageNormal);
        }
        const bool bStockCaret = App.HasWidgetStyle<FEditableTextStyle>(TEXT("NormalEditableText"));
        const FSlateBrush StockCaret = bStockCaret
            ? App.GetWidgetStyle<FEditableTextStyle>(TEXT("NormalEditableText")).CaretImage
            : FSlateBrush();

        const auto AddBox = [this, &Stock](FEditableTextBoxStyle& Style)
        {
            const auto Same = [&Style](const FBoxTarget& Target) { return Target.Style == &Style; };
            if (Stock.Contains(Style.BackgroundImageNormal) && !Boxes.ContainsByPredicate(Same))
            {
                Boxes.Add({ &Style, Style });
                return true;
            }
            return false;
        };

        for (const FSlateStyleSet* Set : Sets)
        {
            for (TPair<FName, TSharedRef<FSlateWidgetStyle>>& Pair : FStyleSetAccess::WidgetStyles(*Set))
            {
                FSlateWidgetStyle& Widget = Pair.Value.Get();
                const FName Type = Widget.GetTypeName();
                if (Type == FEditableTextBoxStyle::TypeName)
                {
                    AddBox(static_cast<FEditableTextBoxStyle&>(Widget));
                }
                else if (Type == FInlineEditableTextBlockStyle::TypeName)
                {
                    AddBox(static_cast<FInlineEditableTextBlockStyle&>(Widget).EditableTextBoxStyle);
                }
                else if (Type == FSearchBoxStyle::TypeName)
                {
                    FSearchBoxStyle& Search = static_cast<FSearchBoxStyle&>(Widget);
                    if (AddBox(Search.TextBoxStyle))
                    {
                        Searches.Add({ &Search, Search.GlassImage, Search.ClearImage });
                    }
                }
                else if (Type == FEditableTextStyle::TypeName && bStockCaret)
                {
                    FEditableTextStyle& Text = static_cast<FEditableTextStyle&>(Widget);
                    if (Text.CaretImage == StockCaret)
                    {
                        Carets.Add({ &Text, Text.CaretImage });
                    }
                }
            }
        }
        bCollected = true;
    }

    void FTextBoxStyles::Apply(const FString& IconDirectory)
    {
        if (!bPrepared)
        {
            Prepare(IconDirectory);
        }
        if (!bPainted)
        {
            // Slate could not create the textures. Keep the stock fields rather than draw blank ones.
            return;
        }
        if (!bCollected)
        {
            Collect();
        }

        // Bedrock's fields are the same dark well in every theme, with white text and gray read-only text.
        const FSlateColor Text(FLinearColor::White);
        const FSlateColor Subdued(FLinearColor::FromSRGBColor(Glyph));
        for (FBoxTarget& Target : Boxes)
        {
            *Target.Style = Target.Original;
            Target.Style->SetBackgroundImageNormal(Normal)
                .SetBackgroundImageHovered(Hovered)
                .SetBackgroundImageFocused(Hovered)
                .SetBackgroundImageReadOnly(Normal)
                .SetBackgroundColor(FSlateColor(FLinearColor::White))
                .SetForegroundColor(Text)
                .SetFocusedForegroundColor(Text)
                .SetReadOnlyForegroundColor(Subdued);
        }

        // The search glyph and clear cross are Bedrock's, in the field's gray.
        for (FSearchTarget& Target : Searches)
        {
            if (!GlassFile.IsEmpty())
            {
                Target.Style->GlassImage = FSlateVectorImageBrush(
                    GlassFile, FVector2f(Target.OriginalGlass.ImageSize), Subdued);
            }
            if (!ClearFile.IsEmpty())
            {
                Target.Style->ClearImage = FSlateVectorImageBrush(
                    ClearFile, FVector2f(Target.OriginalClear.ImageSize), Subdued);
            }
        }

        for (FCaretTarget& Target : Carets)
        {
            Target.Style->CaretImage = Caret;
        }
        bApplied = true;
    }

    void FTextBoxStyles::Restore()
    {
        if (!bApplied)
        {
            return;
        }

        for (const FBoxTarget& Target : Boxes)
        {
            *Target.Style = Target.Original;
        }
        for (const FSearchTarget& Target : Searches)
        {
            Target.Style->GlassImage = Target.OriginalGlass;
            Target.Style->ClearImage = Target.OriginalClear;
        }
        for (const FCaretTarget& Target : Carets)
        {
            Target.Style->CaretImage = Target.OriginalCaret;
        }
        bApplied = false;
    }
}
