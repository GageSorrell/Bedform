// Applies and restores Bedform's live additions to the native Slate themes.
// (c) 2026 Gage Sorrell. MIT License.

#pragma once

#include "BedformButtonStyle.h"
#include "BedformIconStyle.h"
#include "BedformTabStyle.h"
#include "BedformTextBoxStyle.h"
#include "BedformWindowStyle.h"

#include "Containers/UnrealString.h"
#include "Fonts/CompositeFont.h"
#include "Styling/SlateTypes.h"

struct FSlateDynamicImageBrush;

namespace BedformTheme
{
    class FSlateStyle
    {
    public:
        void Apply(const FString& ResourceDirectory, bool bLight);
        void Restore();

    private:
        FTableRowStyle* ComboRow = nullptr;
        FSlateBrush* Indent = nullptr;
        FSlateBrush* PlacementLabel = nullptr;
        FSlateBrush* PlacementThumbnail = nullptr;
        FTableRowStyle OriginalComboRow;
        FSlateBrush OriginalIndent;
        FSlateColor OriginalPlacementLabel;
        FSlateColor OriginalPlacementThumbnail;
        TSharedPtr<FSlateDynamicImageBrush> LightIndent;
        TSharedPtr<FSlateDynamicImageBrush> DarkIndent;
        TSharedPtr<FCompositeFont> DefaultFont;
        TOptional<int32> BedformTypefaceIndex;
        FButtonStyles Buttons;
        FTabStyles Tabs;
        FIconStyles Icons;
        FTextBoxStyles TextBoxes;
        FWindowStyles Windows;
    };
}
