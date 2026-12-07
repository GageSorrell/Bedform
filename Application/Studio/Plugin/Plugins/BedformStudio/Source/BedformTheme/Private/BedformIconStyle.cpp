/**
 * Swaps Bedrock-style SVG icons into the brushes that the level viewport's toolbar draws.
 *
 * @module BedformStudio/BedformTheme/Private/BedformIconStyle
 *
 * @file      BedformIconStyle.cpp
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

// Swaps Bedrock-style SVG icons into the brushes that the level viewport's toolbar draws.
// (c) 2026 Gage Sorrell. MIT License.

#include "BedformIconStyle.h"

#include "Brushes/SlateImageBrush.h"
#include "Misc/Paths.h"
#include "Styling/AppStyle.h"
#include "Styling/ISlateStyle.h"
#include "Styling/SlateStyleRegistry.h"
#include "Styling/ToolBarStyle.h"

namespace BedformTheme
{
    namespace
    {
        // Each icon in Resources/Theme/Icons, the style names whose brushes draw it, and the stock files whose
        // brushes draw it wherever they are. Each SVG keeps its stock icon's canvas, so the brush keeps its size.
        struct FIcon
        {
            const TCHAR* File;
            const ANSICHAR* Names[4];
            const TCHAR* StockFile;
        };

        const FIcon Icons[] = {
            // The level editor's mode menu shows the current mode, Select by default.
            { TEXT("ModeSelect"), { "LevelEditor.SelectMode", "LevelEditor.SelectMode.Small" } },
            // The transform tools. Commands name the EditorViewport brushes; the toolbar names the others.
            { TEXT("Select"), { "EditorViewport.SelectMode", "ViewportToolbar.TransformSelect" } },
            { TEXT("Translate"), { "EditorViewport.TranslateMode", "ViewportToolbar.TransformTranslate" } },
            { TEXT("Rotate"), { "EditorViewport.RotateMode", "ViewportToolbar.TransformRotate" } },
            { TEXT("Scale"), { "EditorViewport.ScaleMode", "ViewportToolbar.TransformScale" } },
            // The coordinate system toggle shows World or Local.
            { TEXT("World"), { "EditorViewport.RelativeCoordinateSystem_World" } },
            { TEXT("Local"), { "EditorViewport.RelativeCoordinateSystem_Local" } },
            // The options beside split buttons are drawn by widget styles, so match the file too.
            {
                TEXT("More"), { "Icons.EllipsisVerticalNarrow" },
                TEXT("/Slate/Starship/Common/ellipsis-vertical-narrow.svg")
            },
            // The snapping menu and its surface, location, rotation and scale snaps.
            { TEXT("Snap"), { "ViewportToolbar.Snap" } },
            { TEXT("SurfaceSnap"), { "ViewportToolbar.SurfaceSnap", "EditorViewport.ToggleSurfaceSnapping" } },
            { TEXT("SurfaceSnapNormal"), { "ViewportToolbar.SurfaceSnapRotateToNormal" } },
            { TEXT("SnapLocation"), { "ViewportToolbar.SnapLocation", "EditorViewport.LocationGridSnap" } },
            { TEXT("SnapRotation"), { "ViewportToolbar.SnapRotation", "EditorViewport.RotationGridSnap" } },
            { TEXT("SnapScale"), { "ViewportToolbar.SnapScale", "EditorViewport.ScaleGridSnap" } },
            // The camera menu, which the component tree also uses for camera components.
            { TEXT("Camera"), { "ClassIcon.CameraComponent" } },
            { TEXT("Lit"), { "EditorViewport.LitMode" } },
            // The Show menu. These are the editor's shared eye icons, so swap the closed eye with the open one. The
            // Show menu's brush is not the one these names find, so match the stock files too.
            {
                TEXT("Visible"), { "Icons.Visible", "Icons.Visibility" },
                TEXT("/Slate/Starship/Common/visible.svg")
            },
            { TEXT("Hidden"), { "Icons.Hidden" }, TEXT("/Slate/Starship/Common/hidden.svg") },
            { TEXT("Scalability"), { "Icons.Scalability" } },
            // The shared settings gear.
            { TEXT("Settings"), { "Icons.Settings" } },
            // The larger gear that opens the level viewport's settings menu.
            { TEXT("GameSettings"), { "LevelEditor.GameSettings" } },
            // The close crosses on tabs, dialogs and fields, drawn as the Bedform website's modals draw theirs.
            // Widget styles hold copies of them, so match the stock files.
            { TEXT("Close"), { "Icons.X" }, TEXT("/Slate/Starship/Common/close.svg") },
            { TEXT("CloseSmall"), { }, TEXT("/Slate/Starship/Common/close-small.svg") },
            // The viewport layout button, for one pane and for several.
            { TEXT("Pane"), { "EditorViewportToolBar.Maximize.Normal" } },
            { TEXT("Panes"), { "EditorViewportToolBar.Maximize.Checked" } }
        };
    }

    void FIconStyles::Add(const FSlateBrush* Brush, const FString& File)
    {
        if (!Brush || Targets.ContainsByPredicate([Brush](const FTarget& Target) { return Target.Brush == Brush; }))
        {
            return;
        }

        // Keep the stock size and tint, which the icon's widget may rely on, and only change the image.
        FSlateBrush Replacement = FSlateVectorImageBrush(File, FVector2f(Brush->ImageSize), Brush->TintColor);
        Targets.Add({ const_cast<FSlateBrush*>(Brush), *Brush, MoveTemp(Replacement) });
    }

    void FIconStyles::Collect(const FString& IconDirectory)
    {
        const ISlateStyle& App = FAppStyle::Get();
        TArray<TPair<FString, FString>> StockFiles;
        for (const FIcon& Icon : Icons)
        {
            const FString File = IconDirectory / FString(Icon.File) + TEXT(".svg");
            if (!FPaths::FileExists(File))
            {
                continue;
            }

            // The app style falls back to the core style, which owns the shared Icons brushes.
            for (const ANSICHAR* Name : Icon.Names)
            {
                if (Name)
                {
                    Add(App.GetOptionalBrush(Name, nullptr, nullptr), File);
                }
            }
            if (Icon.StockFile)
            {
                StockFiles.Emplace(Icon.StockFile, File);
            }
        }

        if (!StockFiles.IsEmpty())
        {
            FSlateStyleRegistry::IterateAllStyles([this, &StockFiles](const ISlateStyle& Style)
            {
                TArray<const FSlateBrush*> Brushes;
                Style.GetResources(Brushes);
                // Toolbar styles leave their combo buttons out of their resources, though the viewport sizing
                // menu draws its options there.
                for (const FName& Key : Style.GetStyleKeys())
                {
                    if (Style.HasWidgetStyle<FToolBarStyle>(Key))
                    {
                        Style.GetWidgetStyle<FToolBarStyle>(Key).ComboButtonStyle.GetResources(Brushes);
                    }
                }

                for (const FSlateBrush* Brush : Brushes)
                {
                    if (!Brush || Brush->GetImageType() != ESlateBrushImageType::Vector)
                    {
                        continue;
                    }

                    FString Resource = Brush->GetResourceName().ToString();
                    FPaths::NormalizeFilename(Resource);
                    for (const TPair<FString, FString>& Stock : StockFiles)
                    {
                        if (Resource.EndsWith(Stock.Key, ESearchCase::IgnoreCase))
                        {
                            Add(Brush, Stock.Value);
                        }
                    }
                }
                return true;
            });
        }
        bCollected = true;
    }

    void FIconStyles::Apply(const FString& IconDirectory)
    {
        if (!bCollected)
        {
            Collect(IconDirectory);
        }

        for (FTarget& Target : Targets)
        {
            *Target.Brush = Target.Replacement;
        }
        bApplied = true;
    }

    void FIconStyles::Restore()
    {
        if (!bApplied)
        {
            return;
        }

        for (const FTarget& Target : Targets)
        {
            *Target.Brush = Target.Original;
        }
        bApplied = false;
    }
}
