// Registers the Studio authoring module with Unreal Editor.
// (c) 2026 Gage Sorrell. MIT License.

#include "Logging/LogMacros.h"
#include "Modules/ModuleManager.h"

DEFINE_LOG_CATEGORY_STATIC(LogBedformStudioEditor, Log, All);

class FBedformStudioEditorModule final : public IModuleInterface
{
public:
    void StartupModule() override
    {
        UE_LOG(LogBedformStudioEditor, Display, TEXT("Bedform Studio editor module loaded."));
    }
};

IMPLEMENT_MODULE(FBedformStudioEditorModule, BedformStudioEditor);
