// Registers the Studio viewer and render module with Unreal.
// (c) 2026 Gage Sorrell. MIT License.

#include "Logging/LogMacros.h"
#include "Modules/ModuleManager.h"

DEFINE_LOG_CATEGORY_STATIC(LogBedformStudio, Log, All);

class FBedformStudioModule final : public IModuleInterface
{
public:
    void StartupModule() override
    {
        UE_LOG(LogBedformStudio, Display, TEXT("Bedform Studio runtime module loaded."));
    }
};

IMPLEMENT_MODULE(FBedformStudioModule, BedformStudio);
