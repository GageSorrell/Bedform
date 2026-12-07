// Defines the Bedform Studio development project's editor target.
// (c) 2026 Gage Sorrell. MIT License.

using UnrealBuildTool;

public class BedformStudioEditorTarget : TargetRules
{
    public BedformStudioEditorTarget(TargetInfo target) : base(target)
    {
        Type = TargetType.Editor;
        DefaultBuildSettings = BuildSettingsVersion.V7;
        IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_8;
        ExtraModuleNames.Add("BedformStudioHost");
    }
}
