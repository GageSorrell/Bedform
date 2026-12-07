// Updates the shared style values that existing editor widgets reference.
// (c) 2026 Gage Sorrell. MIT License.

#include "BedformSlateStyle.h"

#include "Application/SlateApplicationBase.h"
#include "Brushes/SlateColorBrush.h"
#include "Brushes/SlateDynamicImageBrush.h"
#include "Misc/Paths.h"
#include "Rendering/SlateRenderer.h"
#include "Styling/AppStyle.h"
#include "Styling/CoreStyle.h"
#include "Styling/ISlateStyle.h"
#include "Styling/StyleColors.h"

namespace BedformTheme
{
    namespace
    {
        void UpdateSlate(bool bFontChanged)
        {
            if (FSlateApplicationBase::IsInitialized())
            {
                FSlateApplicationBase& Slate = FSlateApplicationBase::Get();
                if (FSlateRenderer* Renderer = Slate.GetRenderer(); bFontChanged && Renderer)
                {
                    Renderer->FlushFontCache(TEXT("Bedform editor theme changed"));
                }
                Slate.InvalidateAllWidgets(false);
            }
        }
    }

    void FSlateStyle::Apply(const FString& ResourceDirectory, bool bLight)
    {
        if (!ComboRow)
        {
            const ISlateStyle& App = FAppStyle::Get();
            // The editor owns these mutable styles. Preserve their addresses for already-open rows.
            ComboRow = &const_cast<FTableRowStyle&>(App.GetWidgetStyle<FTableRowStyle>("ComboBox.Row"));
            Indent = const_cast<FSlateBrush*>(App.GetBrush("DetailsView.ArrayDropShadow"));
            PlacementLabel = const_cast<FSlateBrush*>(App.GetBrush("PlacementBrowser.Asset.LabelBack"));
            PlacementThumbnail = const_cast<FSlateBrush*>(App.GetBrush("PlacementBrowser.Asset.ThumbnailBackground"));
            OriginalComboRow = *ComboRow;
            OriginalIndent = *Indent;
            OriginalPlacementLabel = PlacementLabel->TintColor;
            OriginalPlacementThumbnail = PlacementThumbnail->TintColor;
        }

        // The selected tab takes the theme's panel color, so tabs are painted for each theme.
        Tabs.Apply(bLight);
        // Windows are framed in the selected tab's bevel, so they are painted for each theme too.
        Windows.Apply(bLight);
        const FSlateColorBrush ComboHover(FStyleColors::Hover);
        ComboRow->SetTextColor(FStyleColors::Foreground)
            .SetSelectedTextColor(FStyleColors::ForegroundHover)
            .SetEvenRowBackgroundHoveredBrush(ComboHover)
            .SetOddRowBackgroundHoveredBrush(ComboHover)
            .SetActiveHoveredBrush(ComboHover)
            .SetActiveHighlightedBrush(ComboHover)
            .SetInactiveHoveredBrush(ComboHover)
            .SetInactiveHighlightedBrush(ComboHover);
        // Details rows draw the indent without brush tint and can already be open when it changes.
        // Load the baked gradients dynamically so the renderer can resolve them after startup.
        if (!LightIndent)
        {
            LightIndent = MakeShared<FSlateDynamicImageBrush>(
                FName(*(ResourceDirectory / TEXT("IndentLight.png"))), OriginalIndent.ImageSize);
            DarkIndent = MakeShared<FSlateDynamicImageBrush>(
                FName(*(ResourceDirectory / TEXT("IndentDark.png"))), OriginalIndent.ImageSize);
        }
        *Indent = *(bLight ? LightIndent : DarkIndent);

        // The stock Place Actors widget copies an explicit white label color into each existing row.
        const FLinearColor PlacementSurface = FLinearColor::FromSRGBColor(FColor(82, 92, 80));
        PlacementLabel->TintColor = bLight ? FSlateColor(PlacementSurface) : OriginalPlacementLabel;
        PlacementThumbnail->TintColor = bLight ? FSlateColor(PlacementSurface) : OriginalPlacementThumbnail;

        // Bedrock's buttons look the same in light and dark menus, so both themes share them.
        Buttons.Apply();
        // The icons are white and take the theme's foreground tint, so both themes share them too.
        Icons.Apply(ResourceDirectory / TEXT("Icons"));
        // Bedrock's text fields are the same in both themes. They follow the icons, whose clear cross the
        // search box replaces with its own.
        TextBoxes.Apply(ResourceDirectory / TEXT("Icons"));

        const FString Fonts = ResourceDirectory / TEXT("Fonts");
        const FString Labels = Fonts / TEXT("minecraft-regular.otf");
        const FString Headings = Fonts / TEXT("cinnangles-ten.ttf");
        const FString Monospace = Fonts / TEXT("Monocraft-Nerd-Regular.ttf");
        bool bFontChanged = false;
        if (!BedformTypefaceIndex.IsSet()
            && FPaths::FileExists(Labels) && FPaths::FileExists(Headings) && FPaths::FileExists(Monospace))
        {
            // Append after Slate's own sub-fonts. Slate tries the stock default and fallback when a glyph
            // is absent here. Existing FSlateFontInfo copies share the same composite and update in place.
            DefaultFont = ConstCastSharedRef<FCompositeFont>(FCoreStyle::GetDefaultFont());
            BedformTypefaceIndex = DefaultFont->SubTypefaces.AddDefaulted();
            FCompositeSubFont& Bedform = DefaultFont->SubTypefaces[BedformTypefaceIndex.GetValue()];
            Bedform.CharacterRanges.Add(TRange<int32>::Inclusive(0, 0x10FFFF));
            for (const FTypefaceEntry& Face : DefaultFont->DefaultTypeface.Fonts)
            {
                const FString& File = Face.Name == TEXT("Mono") ? Monospace
                    : Face.Name == TEXT("Bold") || Face.Name == TEXT("Black") ? Headings
                    : Labels;
                Bedform.Typeface.AppendFont(Face.Name, File, EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
            }
            DefaultFont->MakeDirty();
            bFontChanged = true;
        }
        UpdateSlate(bFontChanged);
    }

    void FSlateStyle::Restore()
    {
        if (!ComboRow)
        {
            return;
        }

        *ComboRow = OriginalComboRow;
        *Indent = OriginalIndent;
        PlacementLabel->TintColor = OriginalPlacementLabel;
        PlacementThumbnail->TintColor = OriginalPlacementThumbnail;
        Windows.Restore();
        Tabs.Restore();
        Buttons.Restore();
        // In the reverse of the order they apply, since the text fields recorded the icons' clear cross.
        TextBoxes.Restore();
        Icons.Restore();
        ComboRow = nullptr;

        const bool bFontChanged = BedformTypefaceIndex.IsSet();
        if (bFontChanged)
        {
            DefaultFont->SubTypefaces.RemoveAt(BedformTypefaceIndex.GetValue());
            DefaultFont->MakeDirty();
            BedformTypefaceIndex.Reset();
            DefaultFont.Reset();
        }
        UpdateSlate(bFontChanged);
    }
}
