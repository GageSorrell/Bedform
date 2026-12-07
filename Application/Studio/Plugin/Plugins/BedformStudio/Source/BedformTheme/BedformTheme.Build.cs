// Declares the editor-only Bedform theme, styling and startup splash module's dependencies.
// (c) 2026 Gage Sorrell. MIT License.

using UnrealBuildTool;

public class BedformTheme : ModuleRules
{
    public BedformTheme(ReadOnlyTargetRules target) : base(target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PrivateDependencyModuleNames.AddRange(new[]
        {
            "ApplicationCore",
            "Core",
            "CoreUObject",
            "DeveloperSettings",
            "Engine",
            "ImageCore",
            "ImageWrapper",
            "Json",
            "Projects",
            "Slate",
            "SlateCore",
            "ToolWidgets",
            "UnrealEd"
        });
    }
}
