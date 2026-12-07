// Stores the editor's Windows app theme preference per project and user.
// (c) 2026 Gage Sorrell. MIT License.

#pragma once

#include "Engine/DeveloperSettings.h"
#include "BedformThemeSettings.generated.h"

UCLASS(Config = EditorPerProjectUserSettings, meta = (DisplayName = "Bedform Studio"))
class UBedformThemeSettings final : public UDeveloperSettings
{
    GENERATED_BODY()

public:
    virtual FName GetCategoryName() const override { return TEXT("Plugins"); }

    UPROPERTY(EditAnywhere, Config, Category = Appearance, meta = (DisplayName = "Follow Windows App Theme"))
    bool bFollowWindowsAppTheme = false;
};
