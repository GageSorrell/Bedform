/**
 * Ordinary React spatial components with typed child contracts, inherited text styles and theme defaults.
 *
 * @module bedform/Spatial/Components
 *
 * @file      Components.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as Mode from "./ThemeMode.js";
import type * as Props from "./ComponentTypes.js";
import { Metrics as BarMetrics, DefaultBarKind } from "./BarArt.js";
import { CheckProps, NumberOf, PoseOf, TextStyleOf } from "./Internal/ComponentRules.js";
import { DefaultFrameVariant, FrameArtOf, FrameMinimum, FrameVariants, IsFrameVariant }
    from "../Canvas/Frame.js";
import { type ImageDescriptor, IsDescriptor } from "../Canvas/Image.js";
import { InternalProp, Kind } from "./Internal/ComponentKind.js";
import { MaxResolution, PreviewRaster } from "./Internal/RasterGrid.js";
import type { Raster, RasterInput } from "./Internal/RasterSource.js";
import type { Activation } from "./ComponentTypes.js";
import { Core } from "./Internal/React/Core.js";
import type { FrameVariant } from "../Canvas/Frame.js";
import { LinePitch } from "./Internal/TextLines.js";
import type { ReactElement } from "./React/index.js";
import { TextFont } from "./ComponentTypes.js";
import type { TextStyle } from "./Internal/ComponentRules.js";
import { Tint } from "../Canvas/Surface.js";
import type { TintInput } from "../Canvas/Color.js";

/**
 * Public prop contracts without a second JSX or React implementation.
 *
 * @category Model
 * @since 1.0.0
 */
export type * from "./ComponentTypes.js";

/**
 * Fonts selectable by Text.
 *
 * @category Constant
 * @since 1.0.0
 */
export { TextFont };

/**
 * Customizable palette and layout defaults, without claiming pixel-qualified native screen artwork.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Theme = Object.freeze({
    Dark: Object.freeze({
        Background: "#313131",
        BarTint: "#FFFFFF",
        BossBarTint: "#AA00AA",
        Callout: Object.freeze({
            AccentWidth: 3,
            Caution: "#F85149",
            Foreground: "#E0E0E0",
            FrameWidth: 1,
            Gap: 2,
            HeadingGap: 3,
            Important: "#AB7DF8",
            Note: "#4493F8",
            Padding: 4,
            Surface: "#1E1E1E",
            Tip: "#3FB950",
            Warning: "#D29922"
        }),
        Content: "#00000080",
        ContentPadding: 4,
        Control: "#555555",
        ControlPadding: 4,
        Divider: "#555555",
        Field: Object.freeze({
            ActiveBorder: "#FFFFFF",
            Border: "#8B8B8B",
            BorderWidth: 1,
            DisabledBorder: "#4D4D4D",
            DisabledForeground: "#6F6F6F",
            DisabledSurface: "#2A2A2A",
            Foreground: "#FFFFFF",
            Padding: 4,
            PendingForeground: "#C6C6C6",
            PendingSurface: "#48494A",
            Placeholder: "#8B8B8B",
            Surface: "#1E1E1E"
        }),
        Foreground: "#4D4D4D",
        FrameMinHeight: 32,
        FrameMinWidth: 32,
        FramePadding: 8,
        TabGap: 2,
        TitleGap: 4
    }),
    Light: Object.freeze({
        Background: "#C6C6C6",
        BarTint: "#FFFFFF",
        BossBarTint: "#AA00AA",
        Callout: Object.freeze({
            AccentWidth: 3,
            Caution: "#CF222E",
            Foreground: "#4D4D4D",
            FrameWidth: 1,
            Gap: 2,
            HeadingGap: 3,
            Important: "#8250DF",
            Note: "#0969DA",
            Padding: 4,
            Surface: "#FFFFFF",
            Tip: "#1A7F37",
            Warning: "#9A6700"
        }),
        Content: "#00000080",
        ContentPadding: 4,
        Control: "#C6C6C6",
        ControlPadding: 4,
        Divider: "#8B8B8B",
        Field: Object.freeze({
            ActiveBorder: "#1E1E1E",
            Border: "#8B8B8B",
            BorderWidth: 1,
            DisabledBorder: "#A0A0A0",
            DisabledForeground: "#8B8B8B",
            DisabledSurface: "#C6C6C6",
            Foreground: "#313131",
            Padding: 4,
            PendingForeground: "#4D4D4D",
            PendingSurface: "#D0D1D4",
            Placeholder: "#8B8B8B",
            Surface: "#FFFFFF"
        }),
        Foreground: "#4D4D4D",
        FrameMinHeight: 32,
        FrameMinWidth: 32,
        FramePadding: 8,
        TabGap: 2,
        TitleGap: 4
    })
} as const);

/**
 * BedformCanvas's 7-by-7 white callout icon masks, tinted with the callout accent when drawn.
 *
 * @category Constant
 * @since 1.0.0
 */
export const CalloutIcon = Object.freeze(Object.fromEntries(
    ([ "Note", "Tip", "Important", "Warning", "Caution" ] as const).map((kind: Props.CalloutKind) =>
    {
        const id = `bedform_canvas:widget_callout_${kind.toLowerCase()}`;
        return [ kind, Object.freeze({ FrameCount: 1,
            FrameTicks: 1,
            Height: 7,
            Id: id,
            Kind: "image",
            Particle: id,
            Version: 1,
            Width: 7 } as const) ];
    })
) as Readonly<Record<Props.CalloutKind, ImageDescriptor>>);

/**
 * BedformCanvas's white toolbar icon masks. RecipeBook is 17 by 17 and the subtle Documentation and
 * Close masks are 15 by 15. Use them as Image children of TabButton to receive state-dependent ink.
 *
 * @category Constant
 * @since 1.0.0
 */
export const TabIcon = Object.freeze(Object.fromEntries(
    ([ "RecipeBook", "Documentation", "Close" ] as const).map((
        name: "RecipeBook" | "Documentation" | "Close"
    ) =>
    {
        const recipe = name === "RecipeBook";
        const id = recipe ? "bedform_canvas:widget_recipe_book_icon"
            : `bedform_canvas:widget_subtle_${name.toLowerCase()}_icon`;
        const size = recipe ? 17 : 15;
        return [ name, Object.freeze({ FrameCount: 1,
            FrameTicks: 1,
            Height: size,
            Id: id,
            Kind: "image",
            Particle: id,
            Version: 1,
            Width: size } as const) ];
    })
) as Readonly<Record<"RecipeBook" | "Documentation" | "Close", ImageDescriptor>>);

/**
 * Default TabButton layout per appearance, in layout pixels: the crafting recipe-book top tab and the
 * toolbar's documentation and close square. Explicit props override each value.
 *
 * @category Constant
 * @since 1.0.0
 */
export const TabButtonSize = Object.freeze({
    recipe: Object.freeze({ Height: 27,
        Width: 25 } as const),
    subtle: Object.freeze({ Height: 15,
        Width: 15 } as const)
} as const);

/**
 * Image transport and readiness for the nearest spatial view.
 *
 * @category Model
 * @since 1.0.0
 */
interface ImagePage
{
    readonly ImageHttp?: Props.ImageHttp;
    readonly Loading?: boolean;
}

const ImagePageContext = Core.createContext<ImagePage>({});
const ThemeContext = Core.createContext<Props.ThemeTokens>(Theme.Dark);
const TextContext = Core.createContext<TextStyle | undefined>(undefined);
const TextFontContext = Core.createContext<TextStyle["Font"]>(TextFont.Mojangles);

/**
 * Rejects direct and fragment-contained bare text before React drops empty scalar children.
 *
 * @category Validation
 * @since 1.0.0
 */
function CheckChildren(children: unknown, text: boolean): void
{
    Core.Children.forEach(children as never, (child: unknown): void =>
    {
        if (
            !text &&
            (typeof child === "string" || typeof child === "number" || typeof child === "bigint")
        )
        {
            throw new Error("Display text must be wrapped in Text.");
        }

        if (
            Core.isValidElement<{
                children?: unknown;
            }>(child) &&
            child.type === Core.Fragment
        )
        {
            CheckChildren(child.props.children, text);
        }
    });
}

/**
 * Props of the nonvisual scope that gives a region its own default Text color.
 *
 * @category Model
 * @since 1.0.0
 */
interface ForegroundScopeProps
{
    readonly Foreground: TintInput;
    readonly children?: unknown;
}

/**
 * Overrides only the inherited Foreground token, adding no host node.
 *
 * @category Constructor
 * @since 1.0.0
 */
function ForegroundScope(props: ForegroundScopeProps): ReactElement
{
    const theme = Core.useContext(ThemeContext);
    const foreground = props.Foreground;
    const value = Core.useMemo(
        (): Props.ThemeTokens => Object.freeze({ ...theme,
            Foreground: foreground }),
        [ theme, foreground ]
    );
    return Core.createElement(ThemeContext.Provider, { value }, props.children as never);
}

/**
 * Creates a host descriptor and a render-time failure receiver for post-reconciliation child checks.
 *
 * @throws { Error } When component props or child contracts are invalid.
 *
 * @category Constructor
 * @since 1.0.0
 */
function useElement(type: string, input: Readonly<Record<string, unknown>>): ReactElement
{
    const theme = Core.useContext(ThemeContext);
    const parent = Core.useContext(TextContext);
    const defaultFont = Core.useContext(TextFontContext);
    const [ failure, setFailure ] = Core.useState<Error | undefined>(undefined);
    const fail = Core.useCallback((error: Error): void => setFailure(error), []);
    if (failure)
    {
        throw failure;
    }

    if (parent && type !== Kind.Text)
    {
        throw new Error("Text may contain only text and nested Text.");
    }

    CheckChildren(input.children, type === Kind.Text);
    const props: Record<string, unknown> = { ...input,
        [InternalProp.Failure]: fail };
    if (type === Kind.View)
    {
        props.Transform = PoseOf(input.Transform as Props.Pose | undefined);
    }

    if (type === Kind.Text)
    {
        const style = TextStyleOf(input as Props.TextProps, theme.Foreground, parent, defaultFont);
        Object.assign(props, style);
        props[InternalProp.TextColor] = input.Color !== undefined;
        CheckProps(type, props);
        return Core.createElement(
            TextContext.Provider,
            { value: style },
            Core.createElement(type, props, input.children as never)
        );
    }

    // A framed panel's interior is its native frame art unless BackgroundColor overrides it.
    if (type === Kind.Panel)
    {
        props.BackgroundColor ??= theme.Background;
    }

    if ([ Kind.Button, Kind.Toggle, Kind.Slider ].includes(type as typeof Kind.Button))
    {
        props.BackgroundColor ??= theme.Control;
        props.Padding ??= theme.ControlPadding;
        if (type !== Kind.Button)
        {
            props.Height ??= 20;
        }
    }

    if (type === Kind.Slot)
    {
        Object.assign(props, {
            Align: input.Align ?? "center",
            Height: input.Height ?? 18,
            Justify: input.Justify ?? "center",
            Padding: input.Padding ?? 1,
            Width: input.Width ?? 18
        });
    }

    if (type === Kind.ItemStack || type === Kind.Mob)
    {
        Object.assign(props, {
            Height: input.Height ?? 16,
            Width: input.Width ?? 16
        });
    }

    if (type === Kind.Image)
    {
        const source = input.Source;
        if (IsDescriptor(source))
        {
            props.Width ??= source.Width;
            props.Height ??= source.Height;
        }

        if (input.Fill)
        {
            props.Position = "absolute";
        }
    }

    if (type === Kind.Divider)
    {
        const length = NumberOf(input.Length ?? 16, "Length");
        const thickness = NumberOf(input.Thickness ?? 1, "Thickness");
        Object.assign(
            props,
            input.Orientation === "vertical"
                ? {
                    Height: input.Height ?? length,
                    Width: input.Width ?? thickness
                }
                : {
                    Height: input.Height ?? thickness,
                    Width: input.Width ?? length
                }
        );
        props.BackgroundColor = input.Color ?? input.BackgroundColor ?? theme.Divider;
        delete props.Color;
    }

    if (type === Kind.Bar)
    {
        const kind = input.Kind === undefined ? DefaultBarKind : input.Kind;
        const metrics = BarMetrics(kind);
        props.Kind = kind;
        props.Width ??= metrics.Width;
        props.Height ??= metrics.Height;
        props.Color ??= kind === "boss" ? theme.BossBarTint : theme.BarTint;
    }

    if (type === Kind.Slider)
    {
        props.Width ??= 100;
    }

    if (type === Kind.TabButton)
    {
        // Defaults follow the current appearance on every render, so switching appearance restyles a
        // mounted tab. A subtle square is transparent at rest and has no padding around its icon.
        props.appearance ??= "recipe";
        const subtle = props.appearance === "subtle";
        const size = subtle ? TabButtonSize.subtle : TabButtonSize.recipe;
        props.Width ??= size.Width;
        props.Height ??= size.Height;
        props.Padding ??= subtle ? 0 : theme.ControlPadding;
        props.Align ??= "center";
        props.Justify ??= "center";
        if (!subtle)
        {
            props.BackgroundColor ??= theme.Control;
        }
    }

    if (type === Kind.Button)
    {
        props.appearance ??= "pause";
        // Minecraft for Windows 1.26.6501.0 uses a container-width pause button and a 128 × 26
        // disconnect button. An unsized spatial pause button can also measure to its content.
        props.Height ??= props.appearance === "raised" ? 26 : 28;
        if (props.appearance === "raised")
        {
            props.Width ??= 128;
        }
    }

    if (type === Kind.Tabs)
    {
        props.Gap ??= theme.TabGap;
        // Buttons of different heights share the frame edge they stand on.
        props.Align ??= "end";
    }

    if ((type === Kind.FramedPanel || type === Kind.TitledPanel || type === Kind.ModalFrame) &&
        IsFrameVariant(input.Variant ?? DefaultFrameVariant))
    {
        // Content keeps the opaque frame's FramePadding gap inside every variant's border, and the
        // frame never shrinks below the size at which its corners draw unscaled.
        const { Border } = FrameArtOf(input.Variant);
        const gap = Math.max(0, theme.FramePadding - FrameVariants[DefaultFrameVariant].Border.Left);
        const minimum = FrameMinimum(input.Variant as FrameVariant | undefined);
        props.Padding ??= Border.Left === Border.Top && Border.Top === Border.Right &&
            Border.Right === Border.Bottom
            ? Border.Left + gap
            : { Bottom: Border.Bottom + gap,
                Left: Border.Left + gap,
                Right: Border.Right + gap,
                Top: Border.Top + gap };
        props.MinWidth ??= Math.max(theme.FrameMinWidth, minimum.Width);
        props.MinHeight ??= Math.max(theme.FrameMinHeight, minimum.Height);
    }

    CheckProps(type, props);
    if (
        [ Kind.ItemStack, Kind.Mob, Kind.Divider, Kind.Image, Kind.Path, Kind.Edge ]
            .includes(type as typeof Kind.ItemStack) &&
        Core.Children.count(input.children as never) !== 0
    )
    {
        throw new Error("This spatial leaf accepts no children.");
    }

    let children = input.children;
    if (type === Kind.ItemStack && ((input.Quantity ?? 1) as number) > 1)
    {
        children = Core.createElement(Kind.StackCount, {
            Color: theme.Foreground,
            Position: "absolute"
        }, String(input.Quantity));
    }

    if (type === Kind.TitledPanel)
    {
        if (!Core.isValidElement(input.Title))
        {
            throw new Error("TitledPanel requires an explicit Text title slot.");
        }

        const loading = props.Variant === "loading" ? FrameArtOf("loading") : undefined;
        const titleGap = (input.TitleGap ?? theme.TitleGap) as number;
        const top = 9;
        if (loading && input.Padding === undefined)
        {
            const inset = Math.max(0, theme.FramePadding - Theme.Dark.FramePadding);
            const { Border } = loading;
            props.Padding = { Bottom: Border.Bottom + inset,
                Left: Border.Left + inset,
                Right: Border.Right + inset,
                Top: top + inset };
        }

        props.Gap = titleGap;
        props.Direction = "column";
        props.Align = "stretch";
        props.Justify = "start";
        children = [
            Core.createElement(
                Kind.Title,
                {
                    Align: "stretch",
                    Justify: "center",
                    MinHeight: loading ? Math.max(0, loading.Border.Top - top - titleGap) : undefined,
                    key: "title"
                },
                input.Title
            ),
            Core.createElement(
                Kind.Content,
                {
                    Align: input.Align ?? "stretch",
                    BackgroundColor: loading
                        ? input.BackgroundColor ??
                            (theme.Content === Theme.Dark.Content ? loading.Interior : theme.Content)
                        : theme.Content,
                    Direction: input.Direction,
                    Gap: input.Gap,
                    Grow: 1,
                    Justify: input.Justify,
                    Padding: theme.ContentPadding,
                    key: "content"
                },
                Core.createElement(ForegroundScope, { Foreground: "#FFFFFF" }, input.children as never)
            )
        ];
    }

    if (type === Kind.Callout)
    {
        if (input.Heading !== undefined && !Core.isValidElement(input.Heading))
        {
            throw new Error("Callout Heading must be an explicit Text element.");
        }

        // Stable keys and host types keep every node mounted when Kind, theme or heading changes.
        const tokens = theme.Callout;
        const kind = input.Kind as Props.CalloutKind;
        const accent = (input.Color ?? tokens[kind]) as TintInput;
        const icon = CalloutIcon[kind];
        const heading = input.Heading ?? Core.createElement(Text, null, kind);
        children = Core.createElement(
            Kind.Content,
            {
                Align: input.Align,
                BackgroundColor: input.BackgroundColor ?? tokens.Surface,
                Gap: input.Gap ?? tokens.Gap,
                Grow: 1,
                Justify: input.Justify,
                Padding: input.Padding ?? tokens.Padding
            },
            Core.createElement(
                Kind.Row,
                { Align: "center",
                    Gap: tokens.HeadingGap,
                    key: "heading" },
                Core.createElement(Kind.Image, { Color: accent,
                    Height: icon.Height,
                    Source: icon,
                    Width: icon.Width,
                    key: "icon" }),
                Core.createElement(
                    Kind.Heading,
                    { key: "title" },
                    Core.createElement(ForegroundScope, { Foreground: accent }, heading as never)
                )
            ),
            Core.createElement(
                ForegroundScope,
                { Foreground: tokens.Foreground,
                    key: "body" },
                input.children as never
            )
        );
        Object.assign(props, {
            Align: "stretch",
            BackgroundColor: accent,
            Direction: "row",
            Gap: 0,
            Justify: "start",
            Padding: {
                Bottom: tokens.FrameWidth,
                Left: tokens.AccentWidth,
                Right: tokens.FrameWidth,
                Top: tokens.FrameWidth
            }
        });
        delete props.Color;
    }

    if (type === Kind.Button || type === Kind.TabButton)
    {
        children = Core.createElement(TextFontContext.Provider, {
            value: TextFont.Legacy
        }, children as never);
    }

    delete props.Title;
    delete props.Heading;
    return Core.createElement(type, props, children as never);
}

/**
 * Creates the world-space widget root with reactive rigid pose and dimensions.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function View(props: Props.ViewProps): ReactElement
{
    const { ImageHttp, Loading, ...view } = props;
    const [ settled, setSettled ] = Core.useState<PromiseLike<unknown> | undefined>(undefined);
    const waiting = typeof Loading === "boolean" ? undefined : Loading;
    Core.useEffect((): (() => void) | undefined =>
    {
        if (!waiting)
        {
            return undefined;
        }

        let active = true;
        const settle = (): void =>
        {
            if (active)
            {
                setSettled(waiting);
            }
        };

        void Promise.resolve(waiting).then(settle, settle);
        return (): void =>
        {
            active = false;
        };
    }, [ waiting ]);
    const pending = Loading === true || waiting !== undefined && waiting !== settled;
    const context = Core.useMemo((): ImagePage =>
        ({ ImageHttp,
            Loading: pending }), [ ImageHttp, pending ]);
    return Core.createElement(ImagePageContext.Provider, { value: context },
        useElement(Kind.View, view as unknown as Readonly<Record<string, unknown>>));
}

/**
 * Creates a general layout panel.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Panel(props: Props.PanelProps): ReactElement
{
    return useElement(Kind.Panel, props as unknown as Readonly<Record<string, unknown>>);
}

/**
 * Places children horizontally.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Row(props: Props.ContainerProps): ReactElement
{
    return useElement(Kind.Row, props as unknown as Readonly<Record<string, unknown>>);
}

/**
 * Places children vertically.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Column(props: Props.ContainerProps): ReactElement
{
    return useElement(Kind.Column, props as unknown as Readonly<Record<string, unknown>>);
}

/**
 * Places a label and optional subtitle above a spatial control, with validation feedback below it.
 *
 * @throws { Error } When children is absent or is not a single React element.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Field(props: Props.FieldProps): ReactElement
{
    const { Label, Message, Status = "idle", Subtitle, children, ...box } = props;
    const { Callout: colors } = Core.useContext(ThemeContext);
    if (!Core.isValidElement(children))
    {
        throw new Error("Field requires one child element.");
    }

    const statuses = {
        error: [ "Error", colors.Caution ],
        success: [ "Success", colors.Tip ],
        warn: [ "Warning", colors.Warning ]
    } as const;
    const [ label, color ] = Status === "idle" ? [ undefined, undefined ] : statuses[Status];

    return Core.createElement(
        Column,
        { Align: "stretch",
            Gap: 2,
            ...box },
        Core.createElement(Text, { children: Label }),
        Subtitle == null ? null : Core.createElement(Text, { children: Subtitle }),
        children,
        label === undefined && Message == null ? null : Core.createElement(Text, {
            ...(color === undefined ? {} : { Color: color }),
            children: Message == null ? label : label === undefined ? Message : [ label, " — ", Message ]
        })
    );
}

/**
 * Creates a text block or an inherited inline color run.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Text(props: Props.TextProps): ReactElement
{
    return useElement(Kind.Text, props as unknown as Readonly<Record<string, unknown>>);
}

/**
 * A decoded source or load error associated with its original request.
 *
 * @category Model
 * @since 1.0.0
 */
interface ImageLoad {
    readonly Source: RasterInput;
    readonly Load: Props.ImageProps["Load"];
    readonly Http: Props.ImageHttp | undefined;
    readonly Raster?: Raster;
    readonly Error?: Error;
}

/**
 * Loads a raster after commit and ignores results from obsolete image requests.
 *
 * @category Loading
 * @since 1.0.0
 */
function useImageRaster(
    source: RasterInput | undefined, load: Props.ImageProps["Load"], http: Props.ImageHttp | undefined
): ImageLoad | undefined
{
    const [ state, setState ] = Core.useState<ImageLoad | undefined>(undefined);
    Core.useEffect((): (() => void) | undefined =>
    {
        if (source === undefined)
        {
            return undefined;
        }

        let active = true;
        const read = async (): Promise<Raster> =>
        {
            const { Decode, Download } = await import("./Internal/RasterSource.js");
            if (typeof source === "string" && /^https?:[/][/]/iu.test(source))
            {
                if (load)
                {
                    return Decode(await load(source));
                }

                if (!http)
                {
                    throw new Error("An HTTP(S) Image source requires View.ImageHttp or Image.Load.");
                }

                return Decode(await Download(source, http));
            }

            return Decode(source);
        };

        void read().then((raster: Raster): void =>
        {
            if (active)
            {
                setState({ Http: http,
                    Load: load,
                    Raster: raster,
                    Source: source });
            }
        }, (cause: unknown): void =>
        {
            if (active)
            {
                setState({ Error: cause instanceof Error ? cause : new Error(String(cause)),
                    Http: http,
                    Load: load,
                    Source: source });
            }
        });
        return (): void =>
        {
            active = false;
        };
    }, [ source, load, http ]);

    return state && state.Source === source && state.Load === load && state.Http === http ? state : undefined;
}

/**
 * Creates a spatial image from a compiled asset or runtime raster data, with an optional preview.
 *
 * @throws { RangeError } If the fit, palette, dithering or resolution settings are invalid.
 * @throws { Error } If a raster fails to load and no OnError handler is present.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Image(props: Props.ImageProps): ReactElement
{
    const { Source, Load, OnError, OnLoad, Colors, Dither, ObjectFit, PixelSize, Resolution,
        Placeholder, BlurDataURL } = props;
    const page = Core.useContext(ImagePageContext);
    const http = Load ? undefined : page.ImageHttp;
    const descriptor = IsDescriptor(Source);
    const options = typeof Placeholder === "object" ? Placeholder : undefined;
    const blur = Placeholder === "blur";
    const thumbnail = blur ? BlurDataURL : typeof Placeholder === "string" &&
        Placeholder.startsWith("data:image/") ? Placeholder : options?.Source;
    const preview = !descriptor && Placeholder !== undefined && Placeholder !== "empty";
    const full = useImageRaster(descriptor ? undefined : Source, Load, http);
    const pending = preview && !full?.Error && (page.Loading === true || !full?.Raster);
    const small = useImageRaster(pending && thumbnail !== Source ? thumbnail : undefined, Load, http);
    const previewSource = pending ? small?.Raster ?? full?.Raster : undefined;
    const limit = options?.SourceResolution ?? (blur ? 8 : undefined);
    const cells = options?.Resolution ?? (blur ? 12 : 8);
    if (blur && !BlurDataURL && typeof Source === "string" && /^https?:[/][/]/iu.test(Source))
    {
        throw new Error("An HTTP(S) Image with Placeholder=\"blur\" requires BlurDataURL.");
    }

    if (blur && BlurDataURL !== undefined && !BlurDataURL.startsWith("data:image/"))
    {
        throw new Error("Image.BlurDataURL must be a raster image data URL.");
    }

    if ((Colors !== undefined && Colors !== false &&
        (!Number.isInteger(Colors) || Colors < 1 || Colors > 256)) ||
        (typeof Dither === "number" && (!Number.isFinite(Dither) || Dither < 0 || Dither > 1)) ||
        (ObjectFit !== undefined && ![ "contain", "cover", "fill" ].includes(ObjectFit)) ||
        (Resolution !== undefined &&
            (!Number.isInteger(Resolution) || Resolution < 1 || Resolution > MaxResolution)) ||
        (PixelSize !== undefined &&
            (!Number.isFinite(PixelSize) || PixelSize <= 0 || Resolution !== undefined)) ||
        (!Number.isInteger(cells) || cells < 1 || cells > 64) ||
        (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 4_096)))
    {
        throw new RangeError("Invalid Image fit, palette, dithering or resolution.");
    }

    const raster = Core.useMemo(
        (): Raster | undefined => previewSource ? PreviewRaster(previewSource, limit, blur) : undefined,
        [ previewSource, limit, blur ]
    );
    const error = full?.Error;
    const loaded = !pending ? full?.Raster : undefined;
    const notifiedError = Core.useRef<Error | undefined>(undefined);
    const notifiedLoad = Core.useRef<Raster | undefined>(undefined);
    Core.useEffect((): void =>
    {
        if (OnError && error && notifiedError.current !== error)
        {
            notifiedError.current = error;
            OnError(error);
        }
    }, [ error, OnError ]);
    Core.useEffect((): void =>
    {
        if (OnLoad && loaded && notifiedLoad.current !== loaded)
        {
            notifiedLoad.current = loaded;
            OnLoad();
        }
    }, [ loaded, OnLoad ]);

    if (!OnError && error)
    {
        throw error;
    }

    return useElement(Kind.Image, { ...props,
        [InternalProp.Raster]: pending ? raster : loaded,
        [InternalProp.RasterIntrinsic]: full?.Raster ?? previewSource,
        [InternalProp.RasterPreview]: pending ? cells : undefined });
}

/**
 * Creates a slot that admits no child or one resolved ItemStack.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Slot(props: Props.SlotProps): ReactElement
{
    return useElement(Kind.Slot, props as unknown as Readonly<Record<string, unknown>>);
}

/**
 * Creates a leaf inventory presentation descriptor.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function ItemStack(props: Props.ItemStackProps): ReactElement
{
    return useElement(Kind.ItemStack, props as unknown as Readonly<Record<string, unknown>>);
}

/**
 * Creates a rectangular viewport with clamped content offsets.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function ScrollView(props: Props.ScrollViewProps): ReactElement
{
    return useElement(Kind.ScrollView, props as unknown as Readonly<Record<string, unknown>>);
}

/**
 * Creates typed Text content and button appearance metadata.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Button(props: Props.ButtonProps): ReactElement
{
    return useElement(Kind.Button, props as unknown as Readonly<Record<string, unknown>>);
}

/**
 * Creates controlled toggle metadata and content.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Toggle(props: Props.ToggleProps): ReactElement
{
    return useElement(Kind.Toggle, props as unknown as Readonly<Record<string, unknown>>);
}

/**
 * Creates controlled slider range metadata and content.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Slider(props: Props.SliderProps): ReactElement
{
    return useElement(Kind.Slider, props as unknown as Readonly<Record<string, unknown>>);
}

/**
 * Default text field sizes in layout pixels. A TextArea's default Height follows its Rows.
 *
 * @category Constant
 * @since 1.0.0
 */
export const TextFieldSize = Object.freeze({
    Input: Object.freeze({ Height: 20,
        Width: 120 } as const),
    TextArea: Object.freeze({ Rows: 4,
        Width: 160 } as const)
} as const);

/**
 * The text a field draws in place of its contents while a concealed edit is in progress.
 *
 * @category Constant
 * @since 1.0.0
 */
export const ConcealedText = "..." as const;

/**
 * The caret a field draws after a live draft.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Caret = "_" as const;

/**
 * Makes player text safe to render: formatting codes (§ and the character after it) and NUL are
 * removed, line breaks are normalized, and a single-line field turns each run of line breaks into a
 * space.
 *
 * @category Converting
 * @since 1.0.0
 */
export function FieldText(value: string, multiline: boolean): string
{
    const text = value.replace(/\r\n?/gu, "\n").replace(/§[^\n]?/gu, "").replaceAll("\u0000", "");
    return multiline ? text : text.replace(/\n+/gu, " ");
}

/**
 * Open editors of one field, by player, with their drafts; the most recently changed comes last.
 *
 * @category Model
 * @since 1.0.0
 */
type Drafts = ReadonlyMap<string, string>;

const NoDrafts: Drafts = new Map();

/**
 * Composes a text field: a bordered host that owns the routed editor callbacks, its surface, and one
 * Text that shows the committed value, the placeholder, a live draft or the concealed indicator.
 * Editor callbacks keep stable identities and forward to the latest props.
 *
 * @throws { Error } When the field has children or invalid props.
 *
 * @category Constructor
 * @since 1.0.0
 */
function useTextField(
    type: typeof Kind.Input | typeof Kind.TextArea,
    input: Props.TextAreaProps
): ReactElement
{
    if (Core.Children.count(input.children as never) !== 0)
    {
        throw new Error("Text fields accept no children; their text is Value.");
    }

    // The host checks the remaining props; these two are read before the host exists.
    if (typeof input.Value !== "string")
    {
        throw new Error("Text fields require a string Value.");
    }

    if (input.Placeholder !== undefined && typeof input.Placeholder !== "string")
    {
        throw new Error("Text field Placeholder must be a string.");
    }

    const theme = Core.useContext(ThemeContext);
    const fontDefault = Core.useContext(TextFontContext);
    const tokens = theme.Field;
    const multiline = type === Kind.TextArea;
    const [ drafts, setDrafts ] = Core.useState<Drafts>(NoDrafts);
    const latest = Core.useRef(input);
    latest.current = input;
    const handlers = Core.useMemo(() =>
    {
        const put = (viewerId: string, value: string) => (current: Drafts): Drafts =>
        {
            const next = new Map(current);
            next.delete(viewerId);
            next.set(viewerId, value);
            return next;
        };

        return Object.freeze({
            OnBlur: (outcome: Props.EditOutcome, event: Activation): void =>
            {
                setDrafts((current: Drafts): Drafts =>
                {
                    if (!current.has(event.ViewerId))
                    {
                        return current;
                    }

                    const next = new Map(current);
                    next.delete(event.ViewerId);
                    return next.size ? next : NoDrafts;
                });
                latest.current.OnBlur?.(outcome, event);
            },
            OnChange: (value: string, event: Activation): void =>
            {
                latest.current.OnChange?.(value, event);
            },
            OnFocus: (event: Activation): void =>
            {
                setDrafts(put(event.ViewerId, latest.current.Value));
                latest.current.OnFocus?.(event);
            },
            OnInput: (value: string, event: Activation): void =>
            {
                setDrafts((current: Drafts): Drafts =>
                    current.has(event.ViewerId) ? put(event.ViewerId, value)(current) : current);
                latest.current.OnInput?.(value, event);
            }
        });
    }, []);
    const editing = drafts.size > 0;
    const display = input.EditingDisplay ?? "live";
    const disabled = input.Disabled === true;
    const live = editing && display === "live";
    const pending = editing && display === "concealed";
    const value = FieldText(live ? [ ...drafts.values() ].at(-1)! : input.Value, multiline);
    const placeholder = FieldText(input.Placeholder ?? "", multiline);
    const foreground = input.Color ?? (disabled ? tokens.DisabledForeground : tokens.Foreground);
    const [ text, color ]: readonly [string, TintInput] = pending
        ? [ ConcealedText, tokens.PendingForeground ]
        : live
            ? [ value + Caret, foreground ]
            : value === "" && placeholder !== ""
                ? [ placeholder, disabled ? tokens.DisabledForeground : tokens.Placeholder ]
                : [ value, foreground ];
    const border = tokens.BorderWidth;
    const inset = tokens.Padding;
    const verticalInset = multiline ? Math.floor(inset / 2) : 0;
    const font = input.Font ?? fontDefault;
    const rows = input.Rows ?? TextFieldSize.TextArea.Rows;
    const lineGap = input.LineGap ?? 0;
    const defaultHeight = multiline
        ? 2 * (border + verticalInset) + rows * LinePitch(font) + Math.max(0, rows - 1) * lineGap
        : TextFieldSize.Input.Height;
    const content = Core.createElement(
        Kind.Content,
        {
            Align: "stretch",
            BackgroundColor: input.BackgroundColor ??
                (disabled ? tokens.DisabledSurface : pending ? tokens.PendingSurface : tokens.Surface),
            Direction: "column",
            Grow: 1,
            Justify: multiline ? "start" : "center",
            Padding: input.Padding ?? { Bottom: verticalInset,
                Left: inset,
                Right: inset,
                Top: verticalInset }
        },
        Core.createElement(Text, {
            Color: color,
            Font: font,
            TextAlign: input.TextAlign,
            ...(multiline ? { LineGap: lineGap } : {}),
            [InternalProp.Keep]: live ? "end" : "start",
            [InternalProp.MaxLines]: multiline ? rows : 1
        } as Props.TextProps, text)
    );
    const host: Record<string, unknown> = {
        ...input,
        ...handlers,
        Align: "stretch",
        BackgroundColor: disabled ? tokens.DisabledBorder
            : editing && display !== "unchanged" ? tokens.ActiveBorder : tokens.Border,
        Direction: "column",
        Height: input.Height ?? defaultHeight,
        Justify: "start",
        Padding: border,
        Width: input.Width ?? (multiline ? TextFieldSize.TextArea.Width : TextFieldSize.Input.Width),
        children: content
    };
    for (const key of [ "Color", "Gap", "Font", "TextAlign", "LineGap" ])
    {
        delete host[key];
    }

    return useElement(type, host);
}

/**
 * Creates a controlled single-line text field, the spatial `<input>`, whose Use opens a modal editor.
 *
 * @throws { Error } When the field has children or invalid props.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Input(props: Props.InputProps): ReactElement
{
    return useTextField(Kind.Input, props);
}

/**
 * Creates a controlled multiline text field, the spatial `<textarea>`, whose Use opens a modal editor.
 *
 * @throws { Error } When the field has children or invalid props.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function TextArea(props: Props.TextAreaProps): ReactElement
{
    return useTextField(Kind.TextArea, props);
}

/**
 * Creates a leaf presentation actor descriptor.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Mob(props: Props.MobProps): ReactElement
{
    return useElement(Kind.Mob, props as unknown as Readonly<Record<string, unknown>>);
}

/**
 * Creates a GFM-style Note, Tip, Important, Warning or Caution alert: an accent pixel frame around a
 * readable body surface with a tinted icon and an internally composed standard Text heading.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Callout(props: Props.CalloutProps): ReactElement
{
    return useElement(Kind.Callout, props as unknown as Readonly<Record<string, unknown>>);
}

/**
 * Creates a noninteractive horizontal or vertical separator in the theme's Divider color.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Divider(props: Props.DividerProps): ReactElement
{
    return useElement(Kind.Divider, props as unknown as Readonly<Record<string, unknown>>);
}

/**
 * Renders a linear, quadratic or cubic Bézier stroke in a spatial View.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Path(props: Props.PathProps): ReactElement
{
    return useElement(Kind.Path, { ...props });
}

/**
 * Renders a Bézier connection with finer tessellation and an optional editable endpoint handle.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Edge(props: Props.EdgeProps): ReactElement
{
    return useElement(Kind.Edge, { ...props });
}

/**
 * Creates controlled HUD-style bar metadata and optional Text content.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Bar(props: Props.BarProps): ReactElement
{
    return useElement(Kind.Bar, props as unknown as Readonly<Record<string, unknown>>);
}

/**
 * Inherits policy metadata without adding a layout or clipping box.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function InputScope(props: Props.InputScopeProps): ReactElement
{
    return useElement(Kind.InputScope, props as unknown as Readonly<Record<string, unknown>>);
}

/**
 * Attaches a row of TabButtons above its framed panel.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Tabs(props: Props.TabsProps): ReactElement
{
    return useElement(Kind.Tabs, props as unknown as Readonly<Record<string, unknown>>);
}

/**
 * Creates independent action or controlled selection metadata.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function TabButton(props: Props.TabButtonProps): ReactElement
{
    return useElement(Kind.TabButton, props as unknown as Readonly<Record<string, unknown>>);
}

/**
 * Creates top-level-only framed content with shared layout insets.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function FramedPanel(props: Props.FramedPanelProps): ReactElement
{
    return useElement(Kind.FramedPanel, props as unknown as Readonly<Record<string, unknown>>);
}

/**
 * Creates framed content and an explicit centered Text title slot.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function TitledPanel(props: Props.TitledPanelProps): ReactElement
{
    return useElement(Kind.TitledPanel, props as unknown as Readonly<Record<string, unknown>>);
}

/**
 * Declares a centered, initially closed modal with read-only content and an optional custom action.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Modal({ ref, Title, children, Action, Width = 128 }: Props.ModalProps): ReactElement | null
{
    const [ open, setOpen ] = Core.useState(false);
    const close = Core.useCallback((): void => setOpen(false), []);
    Core.useImperativeHandle(ref, (): Props.ModalHandle => ({
        Close: close,
        Open: (): void => setOpen(true)
    }), [ close ]);

    const frame = useElement(Kind.ModalFrame, {
        Align: "stretch",
        Gap: 4,
        Position: "absolute",
        Width,
        children: [
            Title == null ? null : Core.createElement(Text, { TextAlign: "center",
                key: "title" }, Title),
            children == null ? null : Core.createElement(Kind.ModalBody, { Align: "stretch",
                key: "body" }, children),
            Core.createElement(Row, { Align: "center",
                Gap: 4,
                Justify: "end",
                key: "actions" },
            Action?.Label && typeof Action.OnActivate === "function"
                ? Core.createElement(Button, { Align: "center",
                    Height: 18,
                    Justify: "center",
                    OnActivate: Action.OnActivate },
                Core.createElement(Row, { Align: "center",
                    Gap: 2 }, Action.Icon ? Core.createElement(Image, { Height: 8,
                    Source: Action.Icon,
                    Width: 8 }) : null, Core.createElement(Text, null, Action.Label)))
                : null,
            Core.createElement(Button, { Align: "center",
                Height: 18,
                Justify: "center",
                OnActivate: close }, Core.createElement(Text, null, "Close")))
        ]
    });
    return open ? frame : null;
}

/**
 * Supplies reactive palette/layout defaults without a host node or a second React implementation.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function ThemeProvider(props: Props.ThemeProviderProps): ReactElement
{
    const parent = Core.useContext(ThemeContext);
    CheckChildren(props.children, false);
    const selection = props.theme;
    const value = Core.useMemo((): Props.ThemeTokens =>
    {
        const mode = typeof selection === "string"
            ? Mode.ThemeMode.Resolved.FromLiteral(selection)
            : selection;
        if (mode !== undefined && !Mode.ThemeMode.Resolved.Is(mode))
        {
            throw new Error("ThemeProvider theme must be light or dark.");
        }

        const base = mode === undefined ? parent : mode.Value === "light" ? Theme.Light : Theme.Dark;
        const callout = Object.freeze({ ...base.Callout,
            ...props.Tokens?.Callout });
        const field = Object.freeze({ ...base.Field,
            ...props.Tokens?.Field });
        const resolved = { ...base,
            ...props.Tokens,
            Callout: callout,
            Field: field };
        for (const key of [
            "Foreground", "Background", "Control", "Content", "Divider", "BarTint", "BossBarTint"
        ] as const)
        {
            Tint(resolved[key]);
        }

        const colors = [ "Surface", "Foreground", "Note", "Tip", "Important", "Warning", "Caution" ] as const;
        for (const key of colors)
        {
            Tint(callout[key]);
        }

        for (const key of [ "FrameWidth", "AccentWidth", "Padding", "Gap", "HeadingGap" ] as const)
        {
            NumberOf(callout[key], `Callout.${key}`);
        }

        for (const key of [
            "Surface",
            "Border",
            "ActiveBorder",
            "Foreground",
            "Placeholder",
            "PendingSurface",
            "PendingForeground",
            "DisabledSurface",
            "DisabledBorder",
            "DisabledForeground"
        ] as const)
        {
            Tint(field[key]);
        }

        for (const key of [ "BorderWidth", "Padding" ] as const)
        {
            NumberOf(field[key], `Field.${key}`);
        }

        for (const key of [
            "FramePadding",
            "ContentPadding",
            "ControlPadding",
            "FrameMinWidth",
            "FrameMinHeight",
            "TabGap",
            "TitleGap"
        ] as const)
        {
            NumberOf(resolved[key], key);
        }

        return Object.freeze(resolved);
    }, [ parent, selection, props.Tokens ]);
    return Core.createElement(ThemeContext.Provider, { value }, props.children);
}
