// Declares the dependencies shared by the Studio viewer and render jobs.
// (c) 2026 Gage Sorrell. MIT License.

using UnrealBuildTool;

public class BedformStudio : ModuleRules
{
    public BedformStudio(ReadOnlyTargetRules target) : base(target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PrivateDependencyModuleNames.AddRange(new[]
        {
            "AssetRegistry",
            "CinematicCamera",
            "ControlRig",
            "Core",
            "CoreUObject",
            "Engine",
            "GeometryCore",
            "GeometryFramework",
            "ImageWrapper",
            "Json",
            "JsonUtilities",
            "LevelSequence",
            "MovieRenderPipelineCore",
            "MovieRenderPipelineRenderPasses",
            "MovieScene",
            "MovieSceneTracks",
            "Niagara",
            "RenderCore",
            "RHI"
        });
    }
}
