/**
 * The demonstration's spatial React widgets for one player: the phone input prompt with a button to
 * start again, and beside it either the text typed on the phone or the photo the phone sent.
 *
 * @module @sorrell/phone-input-demo/Script/App
 *
 * @file      App.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as C from "../../../Package/Bedform/Source/Spatial/Components.js";
import type * as PhoneInput from "../../../Package/Bedform/Source/Spatial/PhoneInput.js";
import * as React from "../../../Package/Bedform/Source/Spatial/React/index.js";
import type * as Store from "./Store.js";
import { FitImage, ImageEdge, ImageResolution, OctantCells, PixelsPerBlock, Tail, TextLimit }
    from "./Presentation.js";
import type { DemoMode } from "./Mode.js";
import type { ReactElement } from "../../../Package/Bedform/Source/Spatial/React/index.js";

const h = React.createElement;
const Dimension = "minecraft:overworld";
const PromptWidth = 200;
const ContentWidth = ImageEdge + 24;
const Muted = "#AAAAAA";

/**
 * Views face north, toward a player at spawn looking south. Local +X runs toward world -X, so a
 * View's position is its top-left corner as that player sees it.
 *
 * @category Constant
 * @since 1.0.0
 */
const FacingNorth = Object.freeze({ w: 0,
    x: 0,
    y: 1,
    z: 0 });

/**
 * Where the widgets stand: the row's distance south of spawn, its top, and each View's left edge in
 * world X. The prompt is on the player's left and the content on their right.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Placement = Object.freeze({
    ContentLeft: 0.875,
    PromptLeft: 4.75,
    Top: -55,
    Z: 4
} as const);

const Terminal: ReadonlySet<PhoneInput.PhoneInputState> =
    new Set([ "received", "rejected", "expired", "closed" ]);

/**
 * The pose of a north-facing View whose top-left corner is at `left`.
 *
 * @category Getter
 * @since 1.0.0
 */
function Pose(left: number): C.Pose
{
    return Object.freeze({
        position: Object.freeze({ x: left,
            y: Placement.Top,
            z: Placement.Z }),
        rotation: FacingNorth
    });
}

/**
 * Props of {@link Demo}. OnRestart opens a new session for the player.
 *
 * @category Model
 * @since 1.0.0
 */
export interface DemoProps
{
    readonly Mode: DemoMode;
    readonly PlayerId: string;
    readonly Store: Store.Store;
    readonly OnRestart: () => void;
}

/**
 * A centered line of text.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Line(text: string, props: C.TextProps = {}): ReactElement<C.TextProps>
{
    return h(C.Text, { TextAlign: "center",
        ...props }, text);
}

/**
 * The text typed on the phone, its most recent named key, and a caret.
 *
 * @category Component
 * @since 1.0.0
 */
function TypedText({ Snapshot: snapshot }: { readonly Snapshot: Store.Snapshot }): ReactElement
{
    const draft = Tail(snapshot.Text, TextLimit);
    return h(C.TitledPanel, { Gap: 6,
        Title: Line("Typed on your phone"),
        Width: ContentWidth },
    draft.length > 0 ? h(C.Text, { Width: ImageEdge }, draft + "_")
        : h(C.Text, { Color: Muted,
            Width: ImageEdge }, "Start typing on your phone…"),
    snapshot.LastKey === undefined ? null : Line(`Last key: ${snapshot.LastKey}`, { Color: Muted }));
}

/**
 * The photo from the phone, drawn by the spatial Image at {@link ImageResolution} samples along its
 * longest edge.
 *
 * @category Component
 * @since 1.0.0
 */
function Photo({ Image: image }: { readonly Image: PhoneInput.PhoneImage }): ReactElement
{
    const [ failure, setFailure ] = React.useState<string | undefined>(undefined);
    const size = FitImage(image.Width, image.Height, ImageEdge);
    const cells = OctantCells(image.Width, image.Height, ImageResolution);
    return h(C.TitledPanel, { Align: "center",
        Gap: 6,
        Title: Line("Your photo"),
        Width: ContentWidth },
    failure === undefined
        ? h(C.Image, { Height: size.Height,
            OnError: (error: Error): void => setFailure(error.message),
            Resolution: ImageResolution,
            Source: image.Bytes,
            Width: size.Width })
        : Line(`The photo could not be drawn: ${failure}`),
    Line(`${image.Width} × ${image.Height} px, drawn as ${cells.Width} × ${cells.Height} octant cells`,
        { Color: Muted }));
}

/**
 * The player's prompt and, once a phone is connected, the text or photo it sent. After a session ends,
 * a button below the prompt starts a new one.
 *
 * @category Component
 * @since 1.0.0
 */
export function Demo(props: DemoProps): ReactElement
{
    const { Mode: mode, OnRestart: restart, PlayerId: playerId, Store: store } = props;
    const snapshot = React.useSyncExternalStore(store.Subscribe, store.Get);
    const ended = snapshot.Status !== undefined && Terminal.has(snapshot.Status.State);
    const again = mode === "image" && snapshot.Image !== undefined
        ? "Request another photo" : "Get a new code";
    const prompt = h(C.View, { Align: "center",
        Dimension,
        Gap: 6,
        PixelsPerBlock,
        Transform: Pose(Placement.PromptLeft),
        Width: PromptWidth,
        key: "prompt" },
    snapshot.Session === undefined ? null
        : h(React.Fragment, { key: `session-${snapshot.Generation}` }, snapshot.Session.Prompt),
    ended ? h(C.Button, { Align: "center",
        Justify: "center",
        OnActivate: (event: C.Activation): void =>
        {
            if (event.ViewerId === playerId)
            {
                restart();
            }
        },
        Width: PromptWidth - 40 }, Line(again)) : null);
    const content = mode === "text"
        ? snapshot.Connected ? h(TypedText, { Snapshot: snapshot }) : null
        : snapshot.Image === undefined ? null : h(Photo, { Image: snapshot.Image,
            key: `photo-${snapshot.Generation}` });
    return h(React.Fragment, null, prompt, content === null ? null : h(C.View, { Dimension,
        PixelsPerBlock,
        Transform: Pose(Placement.ContentLeft),
        Width: ContentWidth,
        key: "content" }, content));
}
