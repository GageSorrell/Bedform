// Registers the Bedform themes and optionally follows Windows app mode.
// (c) 2026 Gage Sorrell. MIT License.

#include "BedformSlateStyle.h"
#include "BedformSplash.h"
#include "BedformThemeSettings.h"

#include "Application/SlateApplicationBase.h"
#include "Containers/Ticker.h"
#include "Dom/JsonObject.h"
#include "HAL/FileManager.h"
#include "HAL/PlatformMisc.h"
#include "Interfaces/IPluginManager.h"
#include "Logging/LogMacros.h"
#include "Misc/CoreDelegates.h"
#include "Misc/FileHelper.h"
#include "Misc/Guid.h"
#include "Misc/Paths.h"
#include "Modules/ModuleManager.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "Settings/EditorStyleSettings.h"
#include "Styling/StyleColors.h"

DEFINE_LOG_CATEGORY_STATIC(LogBedformTheme, Log, All);

namespace BedformTheme
{
    namespace
    {
        FGuid ReadThemeId(const FString& Contents)
        {
            TSharedPtr<FJsonObject> Document;
            FString IdString;
            FGuid Id;
            if (FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Contents), Document)
                && Document.IsValid() && Document->TryGetStringField(TEXT("Id"), IdString))
            {
                FGuid::Parse(IdString, Id);
            }
            return Id;
        }

        FGuid InstallTheme(const FString& Resources, const FString& Filename)
        {
            const FString Source = Resources / TEXT("Themes") / Filename;
            FString Contents;
            FFileHelper::LoadFileToString(Contents, *Source);
            const FGuid Id = ReadThemeId(Contents);
            if (!Id.IsValid())
            {
                UE_LOG(LogBedformTheme, Warning, TEXT("Cannot read packaged theme %s"), *Source);
                return {};
            }

            const FString Directory = FPaths::ProjectContentDir() / TEXT("Slate/Themes");
            const FString Destination = Directory / Filename;
            IFileManager& Files = IFileManager::Get();
            const bool bExists = Files.FileExists(*Destination);
            if (bExists)
            {
                FString Existing;
                if (!FFileHelper::LoadFileToString(Existing, *Destination) || ReadThemeId(Existing) != Id)
                {
                    UE_LOG(LogBedformTheme, Warning, TEXT("Preserving the existing project theme at %s"), *Destination);
                    return {};
                }
                if (Existing == Contents)
                {
                    return Id;
                }
            }
            if (!Files.MakeDirectory(*Directory, true)
                || Files.Copy(*Destination, *Source, bExists /* Replace */) != COPY_OK)
            {
                UE_LOG(LogBedformTheme, Warning, TEXT("Cannot install theme at %s"), *Destination);
            }
            return Id;
        }
    }

    class FBedformThemeModule final : public IModuleInterface
    {
    public:
        void StartupModule() override
        {
            const TSharedPtr<IPlugin> Plugin = IPluginManager::Get().FindPlugin(TEXT("BedformStudio"));
            if (!Plugin)
            {
                return;
            }

            const FString ResourceRoot = FPaths::ConvertRelativePathToFull(Plugin->GetBaseDir() / TEXT("Resources"));
            Resources = ResourceRoot / TEXT("Theme");
            Light = InstallTheme(Resources, TEXT("Bedform Light.json"));
            Dark = InstallTheme(Resources, TEXT("Bedform Dark.json"));
            PrepareSplash(ResourceRoot);
            FCoreDelegates::GetOnPostEngineInit().AddRaw(this, &FBedformThemeModule::StartSlate);
            FCoreDelegates::OnEnginePreExit.AddRaw(this, &FBedformThemeModule::StopSlate);
        }

        void ShutdownModule() override
        {
            FCoreDelegates::GetOnPostEngineInit().RemoveAll(this);
            FCoreDelegates::OnEnginePreExit.RemoveAll(this);
            StopSlate();
        }

    private:
        void StartSlate()
        {
            if (!FSlateApplicationBase::IsInitialized() || IsRunningCommandlet())
            {
                return;
            }
            // Constructing Slate text styles can initialize the default composite font and its GC object.
            Style = MakeUnique<FSlateStyle>();
            USlateThemeManager& Themes = USlateThemeManager::Get();
            ThemeChanged = Themes.OnThemeChanged().AddRaw(this, &FBedformThemeModule::ApplyStyle);
            ApplyStyle(Themes.GetCurrentThemeID());

#if PLATFORM_WINDOWS
            UBedformThemeSettings* Settings = GetMutableDefault<UBedformThemeSettings>();
            SettingsChanged = Settings->OnSettingChanged().AddLambda(
                [this](UObject*, FPropertyChangedEvent&) { UpdateWindowsMode(0.f); });
            UpdateWindowsMode(0.f);
            WindowsTicker = FTSTicker::GetCoreTicker().AddTicker(
                FTickerDelegate::CreateRaw(this, &FBedformThemeModule::UpdateWindowsMode), 0.5f);
#endif
        }

        void StopSlate()
        {
#if PLATFORM_WINDOWS
            if (SettingsChanged.IsValid())
            {
                GetMutableDefault<UBedformThemeSettings>()->OnSettingChanged().Remove(SettingsChanged);
                SettingsChanged.Reset();
                FTSTicker::RemoveTicker(WindowsTicker);
                WindowsTicker.Reset();
            }
#endif
            if (ThemeChanged.IsValid())
            {
                USlateThemeManager::Get().OnThemeChanged().Remove(ThemeChanged);
                ThemeChanged.Reset();
                Style->Restore();
                Style.Reset();
            }
        }

        void ApplyStyle(FGuid Theme)
        {
            if (Theme.IsValid() && (Theme == Light || Theme == Dark))
            {
                Style->Apply(Resources, Theme == Light);
            }
            else
            {
                Style->Restore();
            }
        }

#if PLATFORM_WINDOWS
        bool UpdateWindowsMode(float)
        {
            if (!GetDefault<UBedformThemeSettings>()->bFollowWindowsAppTheme)
            {
                LastWindowsLight.Reset();
                return true;
            }
            FString Mode;
            if (!FPlatformMisc::GetStoredValue(TEXT("Microsoft"),
                TEXT("Windows/CurrentVersion/Themes/Personalize"), TEXT("AppsUseLightTheme"), Mode)
                || (Mode != TEXT("0") && Mode != TEXT("1")))
            {
                return true;
            }

            const bool bLight = Mode == TEXT("1");
            if (!LastWindowsLight.IsSet() || LastWindowsLight.GetValue() != bLight)
            {
                LastWindowsLight = bLight;
                USlateThemeManager& Themes = USlateThemeManager::Get();
                const FGuid Desired = bLight ? Light : Dark;
                if (Desired.IsValid() && Themes.DoesThemeExist(Desired) && Themes.GetCurrentThemeID() != Desired)
                {
                    UEditorStyleSettings* Settings = GetMutableDefault<UEditorStyleSettings>();
                    Settings->CurrentAppliedTheme = Desired;
                    Settings->SaveConfig();
                    Themes.ApplyTheme(Desired);
                }
            }
            return true;
        }

        TOptional<bool> LastWindowsLight;
        FDelegateHandle SettingsChanged;
        FTSTicker::FDelegateHandle WindowsTicker;
#endif
        FDelegateHandle ThemeChanged;
        FString Resources;
        FGuid Light;
        FGuid Dark;
        TUniquePtr<FSlateStyle> Style;
    };
}

IMPLEMENT_MODULE(BedformTheme::FBedformThemeModule, BedformTheme);
