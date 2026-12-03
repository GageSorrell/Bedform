/**
 * The framed in-game prompt shared by live keyboard sessions and image requests: the bedform.dev link
 * as a locally generated QR code, the short code, what will happen, the phone's proof with Approve and
 * Reject, Close, countdown warnings, and the reason a session ended with how to start again.
 *
 * @module bedform/Spatial/Internal/PhoneInput/Prompt
 *
 * @file      Prompt.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type * as Types from "./Types.js";
import { Button, FramedPanel, Image, Row, Text } from "../../Components.js";
import { EncodeQr, QrPng } from "./QrCode.js";
import { ImageSession, type Session } from "./Session.js";
import type { Activation } from "../../ComponentTypes.js";
import { Core } from "../React/Core.js";
import type { ReactElement } from "react";
import { TerminationReason } from "./Protocol.Generated.js";

/**
 * Modules of quiet zone around the QR code.
 *
 * @category Constant
 * @since 1.0.0
 */
export const QuietZone = 4;

/**
 * Plain-language explanations of every termination reason, shown in the prompt.
 *
 * @category Constant
 * @since 1.0.0
 */
export const ReasonText: Readonly<Record<TerminationReason, string>> = Object.freeze({
    acknowledgement_declined: "The image terms were declined on the phone.",
    admission_disabled: "Phone input is not accepting new sessions right now.",
    anchor_removed: "What this session was attached to is gone.",
    bds_connection_lost: "The server lost its connection to bedform.dev.",
    bds_shutdown: "The server is shutting down or reloading.",
    claim_abandoned: "The phone left before you approved it.",
    closed_in_game: "You closed this session.",
    code_expired_never_opened: "The code expired before it was used.",
    code_expired_unclaimed: "The code expired before the phone connected.",
    idle_timeout: "The phone was idle for too long.",
    image_received: "The image was received.",
    lifetime_reached: "This session reached its time limit.",
    malformed_frames: "The phone sent invalid data.",
    operator_revoked: "An operator ended this session.",
    out_of_area: "You left the area for this session.",
    page_closed: "The page on the phone was closed.",
    phone_connection_lost: "The phone lost its connection.",
    phone_ended: "The session was ended on the phone.",
    player_afk: "You were away for too long.",
    player_died: "You died.",
    player_left_before_approval: "You left before approving the phone.",
    prompt_disposed: "This prompt was closed.",
    proof_rejected: "You rejected the phone.",
    proof_timeout: "The phone was not approved in time.",
    quota_exhausted: "This server has reached its phone input limit for now.",
    reconnect_grace_expired: "You did not rejoin in time.",
    second_phone_claim: "A second phone tried to use the code, so it was cancelled.",
    session_disposed: "The add-on ended this session.",
    superseded: "A newer session replaced this one.",
    upload_rejections: "The image failed its checks too many times.",
    widget_removed: "What this session was typing into is gone.",
    wrong_kind_frames: "The phone sent the wrong kind of input."
} satisfies Record<TerminationReason, string>);

const CountdownText: Readonly<Record<Types.CountdownKind, string>> = Object.freeze({
    afk: "You seem to be away",
    distance: "Return to the area",
    grace: "Waiting for you to rejoin",
    idle: "The phone has been idle"
});

/**
 * Props of the shared prompt.
 *
 * @category Model
 * @since 1.0.0
 */
export interface PromptProps
{
    readonly Session: Session;
}

/**
 * A rendered link QR code: one PNG pixel per module, and its side in pixels including the quiet zone.
 *
 * @category Model
 * @since 1.0.0
 */
export interface LinkQrImage
{
    readonly Png: Uint8Array;
    readonly Side: number;
}

/**
 * The PNG of a public link's QR code, with a light quiet zone of {@link QuietZone} modules.
 *
 * @category Encoding
 * @since 1.0.0
 */
export function LinkQr(Url: string): LinkQrImage
{
    const matrix: ReturnType<typeof EncodeQr> = EncodeQr(Url);
    return Object.freeze({
        Png: QrPng(matrix, QuietZone, 1),
        Side: matrix.Size + QuietZone * 2
    });
}

/**
 * A Text element.
 *
 * @category Presentation
 * @since 1.0.0
 */
function Line(Content: string, Key?: string): ReactElement
{
    return Core.createElement(Text, {
        TextAlign: "center",
        children: Content,
        key: Key
    });
}

/**
 * A Button that only the owning player can activate.
 *
 * @category Presentation
 * @since 1.0.0
 */
function OwnerButton(Label: string, Session: Session, Action: () => void,
    Variant?: "gray" | "purple"): ReactElement
{
    return Core.createElement(Button, {
        OnActivate: (Event: Activation): void =>
        {
            if (Event.ViewerId === Session.PlayerId)
            {
                Action();
            }
        },
        children: Line(Label),
        key: Label,
        variant: Variant
    });
}

/**
 * The shared framed prompt. Mounting it counts as showing the session; unmounting the last prompt
 * ends the session, unless the player has left the game.
 *
 * @category Component
 * @since 1.0.0
 */
export function PhonePrompt({ Session: session }: PromptProps): ReactElement
{
    const status: Types.PhoneInputStatus = Core.useSyncExternalStore(
        (Listener: () => void): (() => void) => session.Subscribe(Listener),
        (): Types.PhoneInputStatus => session.Status
    );
    Core.useEffect((): (() => void) =>
    {
        session.PromptMounted();
        return (): void => session.PromptUnmounted();
    }, [ session ]);
    const url: string | undefined = status.Url;
    const qr: LinkQrImage | undefined = Core.useMemo((): LinkQrImage | undefined =>
        url === undefined ? undefined : LinkQr(url), [ url ]);
    const request: ImageSession | undefined = session instanceof ImageSession ? session : undefined;
    const image: boolean = request !== undefined;
    const children: Array<ReactElement> = [
        Line(`${ session.DisplayName } asks for ${ image ? "an image" : "phone typing" }`, "title")
    ];
    if (request?.Purpose !== undefined)
    {
        children.push(Line(request.Purpose, "purpose"));
    }

    const close: ReactElement = OwnerButton("Close", session,
        (): void => session.End(TerminationReason.ClosedInGame));
    switch (status.State)
    {
        case "connecting":
            children.push(Line("Connecting to bedform.dev…", "state"), close);
            break;
        case "waiting":
            if (qr !== undefined)
            {
                children.push(Core.createElement(Image, {
                    Colors: 2,
                    Dither: false,
                    Height: qr.Side * 2,
                    ObjectFit: "contain",
                    Resolution: qr.Side,
                    Source: qr.Png,
                    Width: qr.Side * 2,
                    key: "qr"
                }));
            }

            children.push(
                Line("Scan the code, or go to bedform.dev and enter", "how"),
                Line(status.Code ?? "", "code"),
                Line(image ?
                    "You will choose or take a photo on your phone. " +
                    "It is screened on the phone before it is sent." :
                    "What you type on your phone will appear here live.", "what"),
                close
            );
            break;
        case "claimed":
            children.push(
                Line("A phone wants to connect. Approve only if it shows", "proof-how"),
                Line(status.Proof ?? "", "proof"),
                Core.createElement(Row, {
                    Gap: 4,
                    children: [
                        OwnerButton("Approve", session, (): void => session.Approve(), "purple"),
                        OwnerButton("Reject", session,
                            (): void => session.End(TerminationReason.ProofRejected)),
                        close
                    ],
                    key: "actions"
                })
            );
            break;
        case "approved":
            children.push(Line(image ? "Waiting for the photo from your phone." : "Type on your phone.",
                "state"), close);
            break;
        case "receiving":
            children.push(Line("Receiving the image… " +
                `${ status.Progress?.Received ?? 0 }/${ status.Progress?.Total ?? 0 }`,
            "state"), close);
            break;
        case "paused":
            children.push(Line(status.PauseCause === "out_of_area" ?
                "Paused: return to the area to keep going." :
                "Paused until you rejoin.", "state"), close);
            break;
        default:
            children.push(Line(status.Reason === undefined ? "This session ended." :
                ReasonText[status.Reason], "reason"));
            if (status.Reason !== TerminationReason.ImageReceived)
            {
                children.push(Line("To start again, use the add-on again to get a new code.", "again"));
            }

            break;
    }

    if (status.Countdown !== undefined)
    {
        children.push(Line(`${ CountdownText[status.Countdown.Kind] }: ends in ` +
            `${ Math.ceil(status.Countdown.RemainingMs / 1_000) }s`, "countdown"));
    }

    return Core.createElement(FramedPanel, {
        Align: "center",
        Gap: 4,
        Width: 200,
        children
    });
}
