/**
 * HTTP endpoints of the phone input relay: lookup without claim, decline of an unclaimed code, and
 * the page-closed beacon. Bodies are sent as `text/plain` JSON, which the relay accepts and which
 * needs no CORS preflight.
 */

import { RelayBaseUrl } from "./Config";
import {
  Endpoint,
  ErrorCode,
  SessionKind,
  type Http,
  type ImageLimits,
} from "./Protocol";

/** What a lookup returns: the session details, or why there are none. */
export type LookupResult =
  | { readonly ok: true; readonly session: Http.LookupResponse }
  | { readonly ok: false; readonly error: ErrorCode | "network" };

/** The HTTP operations the page needs. Tests substitute their own. */
export interface RelayHttp {
  Lookup(Code: string): Promise<LookupResult>;
  /** Ends an unclaimed session. `Unloading` sends it with `sendBeacon` so it survives the page. */
  Decline(Code: string, Reason: Http.DeclineRequest["reason"], Unloading: boolean): Promise<void>;
  /** The unload beacon after a claim. */
  PageClosed(Token: string): void;
}

/** The URL of a relay endpoint. */
export function EndpointUrl(Name: typeof Endpoint[keyof typeof Endpoint]): string {
  return `${RelayBaseUrl}${Name}`;
}

/** The WebSocket URL of the phone endpoint. */
export function PhoneSocketUrl(): string {
  return EndpointUrl(Endpoint.Phone).replace(/^http/u, "ws");
}

/** The relay's HTTP endpoints over `fetch` and `navigator.sendBeacon`. */
export const BrowserRelayHttp: RelayHttp = Object.freeze({
  async Lookup(Code: string): Promise<LookupResult> {
    let response: Response;
    try {
      response = await fetch(EndpointUrl(Endpoint.Lookup), {
        method: "POST",
        headers: { "content-type": "text/plain;charset=UTF-8" },
        body: JSON.stringify({ code: Code } satisfies Http.LookupRequest),
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
    } catch {
      return { ok: false, error: "network" };
    }

    const body: unknown = await response.json().catch(() => undefined);
    if (response.ok) {
      const session: Http.LookupResponse | undefined = ParseLookup(body);
      return session === undefined ? { ok: false, error: ErrorCode.Malformed } : { ok: true, session };
    }

    return { ok: false, error: ParseError(body) ?? (response.status === 404 ? ErrorCode.NotFound : ErrorCode.Unavailable) };
  },

  async Decline(Code: string, Reason: Http.DeclineRequest["reason"], Unloading: boolean): Promise<void> {
    const body: string = JSON.stringify({ code: Code, reason: Reason } satisfies Http.DeclineRequest);
    if (Unloading) {
      Beacon(EndpointUrl(Endpoint.Decline), body);
      return;
    }

    await fetch(EndpointUrl(Endpoint.Decline), {
      method: "POST",
      headers: { "content-type": "text/plain;charset=UTF-8" },
      body,
      keepalive: true,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    }).catch(() => undefined);
  },

  PageClosed(Token: string): void {
    Beacon(EndpointUrl(Endpoint.PageClosed), JSON.stringify({ token: Token } satisfies Http.PageClosedRequest));
  },
});

/** Sends a body that must survive unloading the page: `sendBeacon`, else a `keepalive` fetch. */
function Beacon(Url: string, Body: string): void {
  const blob: Blob = new Blob([ Body ], { type: "text/plain;charset=UTF-8" });
  if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon(Url, blob)) {
    return;
  }

  void fetch(Url, {
    method: "POST",
    headers: { "content-type": "text/plain;charset=UTF-8" },
    body: Body,
    keepalive: true,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  }).catch(() => undefined);
}

function IsRecord(Value: unknown): Value is Record<string, unknown> {
  return typeof Value === "object" && Value !== null && !Array.isArray(Value);
}

/** Parses image limits, or `null`. Returns `undefined` when malformed. */
export function ParseImageLimits(Value: unknown): ImageLimits | null | undefined {
  if (Value === null) {
    return null;
  }

  if (!IsRecord(Value) || !IsPositiveInteger(Value.maxEdge) || !IsPositiveInteger(Value.maxBytes)) {
    return undefined;
  }

  return { maxEdge: Value.maxEdge, maxBytes: Value.maxBytes };
}

/** Validates a lookup answer. */
export function ParseLookup(Value: unknown): Http.LookupResponse | undefined {
  if (!IsRecord(Value)) {
    return undefined;
  }

  const { kind, addonName, purpose } = Value;
  const image: ImageLimits | null | undefined = ParseImageLimits(Value.image);
  if (
    (kind !== SessionKind.Keyboard && kind !== SessionKind.Image)
    || typeof addonName !== "string"
    || (purpose !== null && typeof purpose !== "string")
    || image === undefined
    || (kind === SessionKind.Image && image === null)
  ) {
    return undefined;
  }

  return { kind, addonName, purpose, image };
}

function ParseError(Value: unknown): ErrorCode | undefined {
  if (!IsRecord(Value) || typeof Value.error !== "string") {
    return undefined;
  }

  return (Object.values(ErrorCode) as string[]).includes(Value.error) ? Value.error as ErrorCode : undefined;
}

function IsPositiveInteger(Value: unknown): Value is number {
  return typeof Value === "number" && Number.isSafeInteger(Value) && Value > 0;
}
