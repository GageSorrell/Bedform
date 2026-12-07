// Defines the Bedform Studio development project's game target.
// (c) 2026 Gage Sorrell. MIT License.

using UnrealBuildTool;

public class BedformStudioTarget : TargetRules
{
    public BedformStudioTarget(TargetInfo target) : base(target)
    {
        Type = TargetType.Game;
        DefaultBuildSettings = BuildSettingsVersion.V7;
        IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_8;
        ExtraModuleNames.Add("BedformStudioHost");
    }
}
