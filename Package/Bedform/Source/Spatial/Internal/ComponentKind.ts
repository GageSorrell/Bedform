/**
 * Canonical spatial host kinds and private render-failure routing keys.
 *
 * @module bedform/Spatial/Internal/ComponentKind
 *
 * @file      ComponentKind.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/**
 * The structural host vocabulary; native content identifiers and saved-world data are unaffected.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Kind = Object.freeze({
    Bar: "bedform:Bar",
    Button: "bedform:Button",
    Callout: "bedform:Callout",
    Column: "bedform:Column",
    Content: "bedform:Content",
    Divider: "bedform:Divider",
    Edge: "bedform:Edge",
    FramedPanel: "bedform:FramedPanel",
    Heading: "bedform:Heading",
    Image: "bedform:Image",
    Input: "bedform:Input",
    InputScope: "bedform:InputScope",
    ItemStack: "bedform:ItemStack",
    Mob: "bedform:Mob",
    ModalBody: "bedform:ModalBody",
    ModalFrame: "bedform:ModalFrame",
    NavigationOutlet: "bedform:NavigationOutlet",
    NavigationPage: "bedform:NavigationPage",
    Panel: "bedform:Panel",
    Path: "bedform:Path",
    Row: "bedform:Row",
    ScrollView: "bedform:ScrollView",
    Slider: "bedform:Slider",
    Slot: "bedform:Slot",
    StackCount: "bedform:StackCount",
    TabButton: "bedform:TabButton",
    Tabs: "bedform:Tabs",
    Text: "bedform:Text",
    TextArea: "bedform:TextArea",
    Title: "bedform:Title",
    TitledPanel: "bedform:TitledPanel",
    Toggle: "bedform:Toggle",
    View: "bedform:View"
} as const);

/**
 * Internal host props for failure routing, explicit Text color tracking and text field overflow.
 * MaxLines limits a Text to that many visual lines, and Keep chooses whether the first ("start") or
 * the last ("end") of them remain; a single kept line at the end holds the longest fitting suffix.
 *
 * @category Constant
 * @since 1.0.0
 */
export const InternalProp = Object.freeze({ Failure: "__bedform_failure",
    Keep: "__bedform_keep",
    MaxLines: "__bedform_max_lines",
    PageMotion: "__bedform_page_motion",
    Raster: "__bedform_raster",
    RasterIntrinsic: "__bedform_raster_intrinsic",
    RasterPreview: "__bedform_raster_preview",
    TextColor: "__bedform_text_color" } as const);
