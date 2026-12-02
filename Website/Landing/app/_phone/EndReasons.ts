/**
 * Plain-language copy for every way a phone input session can end, shown on the end screen.
 */

import { ErrorCode, TerminationReason } from "./Protocol";

/** Reasons the page reaches on its own, without a relay `terminated` status. */
export const LocalEndReason = Object.freeze({
  /** The resume credential no longer works. */
  ResumeFailed: "resume_failed",
  /** Another tab on this phone took over the session. */
  MovedToAnotherTab: "moved_to_another_tab",
  /** The relay closed the session without saying why. */
  Unknown: "unknown",
} as const);

/** Any end reason the page shows. */
export type EndReason = TerminationReason | typeof LocalEndReason[keyof typeof LocalEndReason];

/** How an end screen reads. */
export interface EndCopy {
  readonly title: string;
  readonly detail: string;
  /** False for a successful finish, which needs no retry steps. */
  readonly restart: boolean;
}

const Ended = "Session ended";

const Copy: Readonly<Record<EndReason, EndCopy>> = Object.freeze({
  [TerminationReason.PhoneEnded]: { title: Ended, detail: "You ended the session on this phone.", restart: true },
  [TerminationReason.AcknowledgementDeclined]: {
    title: Ended,
    detail: "The image request was cancelled because the image responsibilities were not accepted.",
    restart: true,
  },
  [TerminationReason.PlayerAfk]: { title: Ended, detail: "You were inactive in Minecraft for too long.", restart: true },
  [TerminationReason.OutOfArea]: { title: Ended, detail: "You stayed outside the area this add-on uses for too long.", restart: true },
  [TerminationReason.AnchorRemoved]: { title: Ended, detail: "What this session was attached to in the world was removed.", restart: true },
  [TerminationReason.PlayerDied]: { title: Ended, detail: "Your player died in Minecraft.", restart: true },
  [TerminationReason.ProofRejected]: { title: Ended, detail: "The four-digit code was rejected in Minecraft.", restart: true },
  [TerminationReason.ClosedInGame]: { title: Ended, detail: "The prompt was closed in Minecraft.", restart: true },
  [TerminationReason.SessionDisposed]: { title: Ended, detail: "The add-on closed this session.", restart: true },
  [TerminationReason.PromptDisposed]: { title: Ended, detail: "The add-on closed this prompt.", restart: true },
  [TerminationReason.WidgetRemoved]: { title: Ended, detail: "The add-on removed what this session controlled.", restart: true },
  [TerminationReason.BdsShutdown]: { title: Ended, detail: "The Minecraft server is shutting down or reloading.", restart: true },
  [TerminationReason.PlayerLeftBeforeApproval]: {
    title: Ended,
    detail: "You left the game before approving this phone.",
    restart: true,
  },
  [TerminationReason.ReconnectGraceExpired]: {
    title: Ended,
    detail: "You left the game and did not rejoin in time.",
    restart: true,
  },
  [TerminationReason.ProofTimeout]: { title: Ended, detail: "The four-digit code was not approved in Minecraft in time.", restart: true },
  [TerminationReason.ClaimAbandoned]: { title: Ended, detail: "This page closed before the phone was approved.", restart: true },
  [TerminationReason.SecondPhoneClaim]: {
    title: Ended,
    detail: "Another device tried to use this code, so it was cancelled to keep your session safe.",
    restart: true,
  },
  [TerminationReason.CodeExpiredNeverOpened]: { title: Ended, detail: "The code expired.", restart: true },
  [TerminationReason.CodeExpiredUnclaimed]: { title: Ended, detail: "The code expired before this phone connected.", restart: true },
  [TerminationReason.IdleTimeout]: { title: Ended, detail: "Nothing was sent for too long.", restart: true },
  [TerminationReason.PageClosed]: { title: Ended, detail: "This page was closed for too long.", restart: true },
  [TerminationReason.LifetimeReached]: { title: Ended, detail: "The session reached its time limit.", restart: true },
  [TerminationReason.ImageReceived]: { title: "Image sent", detail: "Minecraft received your image.", restart: false },
  [TerminationReason.Superseded]: { title: Ended, detail: "A newer request replaced this one.", restart: true },
  [TerminationReason.BdsConnectionLost]: { title: Ended, detail: "The Minecraft server lost its connection.", restart: true },
  [TerminationReason.PhoneConnectionLost]: { title: Ended, detail: "This phone lost its connection for too long.", restart: true },
  [TerminationReason.UploadRejections]: {
    title: Ended,
    detail: "Minecraft could not accept the image after three attempts.",
    restart: true,
  },
  [TerminationReason.WrongKindFrames]: { title: Ended, detail: "This page sent input the session does not accept.", restart: true },
  [TerminationReason.MalformedFrames]: { title: Ended, detail: "This page sent input the session could not read.", restart: true },
  [TerminationReason.QuotaExhausted]: { title: Ended, detail: "The server reached its phone input limit. Try again later.", restart: true },
  [TerminationReason.OperatorRevoked]: { title: Ended, detail: "Bedform ended this session.", restart: true },
  [TerminationReason.AdmissionDisabled]: { title: Ended, detail: "Phone input is paused right now. Try again later.", restart: true },
  [LocalEndReason.ResumeFailed]: { title: Ended, detail: "This session can no longer be continued.", restart: true },
  [LocalEndReason.MovedToAnotherTab]: {
    title: "Continued elsewhere",
    detail: "This session continued in another tab on this phone.",
    restart: false,
  },
  [LocalEndReason.Unknown]: { title: Ended, detail: "The session ended.", restart: true },
});

/** The copy for an end reason. */
export function EndCopyFor(Reason: EndReason): EndCopy {
  return Copy[Reason] ?? Copy[LocalEndReason.Unknown];
}

/** Why a code cannot be used, before any session exists. */
export function UnavailableCopy(Error: ErrorCode | "network" | "connection"): string {
  switch (Error) {
    case ErrorCode.NotFound:
      return "This code is not valid, has expired, or was already used.";
    case ErrorCode.AlreadyClaimed:
      return "This code was already used on another device.";
    case ErrorCode.RateLimited:
      return "Too many attempts from this network. Wait a minute, then try again.";
    case ErrorCode.AdmissionClosed:
    case ErrorCode.Capacity:
      return "Phone input is not available right now. Try again later.";
    case "network":
      return "Bedform could not be reached. Check your connection, then reload this page.";
    case "connection":
      return "The connection to Bedform was lost before this phone connected.";
    default:
      return "Bedform could not open this code right now. Try again later.";
  }
}

/** Steps to start again, shown with every end screen that offers them. */
export const RestartSteps: readonly string[] = Object.freeze([
  "In Minecraft, open the add-on's phone prompt again to get a new code.",
  "Scan its QR code, or enter the code at bedform.dev.",
]);
