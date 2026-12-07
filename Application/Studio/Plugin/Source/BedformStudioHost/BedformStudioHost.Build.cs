// Declares the development project's primary module dependencies.
// (c) 2026 Gage Sorrell. MIT License.

using UnrealBuildTool;

public class BedformStudioHost : ModuleRules
{
    public BedformStudioHost(ReadOnlyTargetRules target) : base(target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PrivateDependencyModuleNames.Add("Core");
    }
}
