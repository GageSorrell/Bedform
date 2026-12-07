// Declares the Studio authoring, import, and render queue editor dependencies.
// (c) 2026 Gage Sorrell. MIT License.

using UnrealBuildTool;

public class BedformStudioEditor : ModuleRules
{
    public BedformStudioEditor(ReadOnlyTargetRules target) : base(target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PrivateDependencyModuleNames.AddRange(new[]
        {
            "AssetTools",
            "BedformStudio",
            "ControlRigEditor",
            "Core",
            "CoreUObject",
            "Engine",
            "InterchangeEditor",
            "InterchangeEngine",
            "LevelEditor",
            "MovieRenderPipelineEditor",
            "PropertyEditor",
            "Sequencer",
            "Slate",
            "SlateCore",
            "ToolMenus",
            "UnrealEd"
        });
    }
}
