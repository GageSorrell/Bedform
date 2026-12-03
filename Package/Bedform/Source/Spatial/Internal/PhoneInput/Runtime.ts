/**
 * The phone input runtime: the configured host services, one relay connection per add-on, supersession
 * of an older session for the same player and add-on, and the world and system events that end or
 * pause sessions, subscribed only while a session is open.
 *
 * @module bedform/Spatial/Internal/PhoneInput/Runtime
 *
 * @file      Runtime.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type * as Types from "./Types.js";
import { type Context, ImageSession, KeyboardSession, type Link, type Session } from "./Session.js";
import type { Host, NativeWorld } from "./Services.js";
import { Connection } from "./Connection.js";
import { TerminationReason } from "./Protocol.Generated.js";

/**
 * Sessions, connections and event subscriptions for one configured host.
 *
 * @category Model
 * @since 1.0.0
 */
export class Runtime
{
    public readonly Connections: Map<string, Connection> = new Map();

    private readonly Sessions: Set<Session> = new Set();

    private readonly Owners: Map<string, Session> = new Map();

    private Unsubscribe: (() => void) | undefined;

    private readonly Context: Context;

    /**
     * Creates a runtime over host services. Nothing is subscribed or connected until a session opens.
     *
     * @category Constructor
     * @since 1.0.0
     */
    public constructor(public readonly Host: Host)
    {
        this.Context = Object.freeze({
            Link: (AddonId: string, DisplayName: string): Link => this.Link(AddonId, DisplayName),
            Now: (): number => Host.Clock.Now(),
            Released: (Released: Session): void => this.Release(Released),
            Schedule: (DelayMs: number, Callback: () => void): (() => void) =>
                Host.Clock.Schedule(DelayMs, Callback)
        });
    }

    /**
     * Number of open sessions.
     *
     * @category Getter
     * @since 1.0.0
     */
    public get Open(): number
    {
        return this.Sessions.size;
    }

    /**
     * Opens a live keyboard session, superseding the player's previous session for the add-on.
     *
     * @category Constructor
     * @since 1.0.0
     */
    public Keyboard(Options: Types.LiveKeyboardOptions): KeyboardSession
    {
        return this.Begin(new KeyboardSession(this.Context, Options));
    }

    /**
     * Opens an image request, superseding the player's previous session for the add-on.
     *
     * @category Constructor
     * @since 1.0.0
     */
    public Image(Options: Types.PhoneImageOptions): ImageSession
    {
        return this.Begin(new ImageSession(this.Context, Options));
    }

    /**
     * Ends every open session with `bds_shutdown`.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    public Shutdown(): void
    {
        for (const session of [ ...this.Sessions ])
        {
            session.End(TerminationReason.BdsShutdown);
        }
    }

    /**
     * Registers and starts a session.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    private Begin<Kind extends Session>(Created: Kind): Kind
    {
        const owner: string = `${ Created.AddonId }\u0000${ Created.PlayerId }`;
        const previous: Session | undefined = this.Owners.get(owner);
        if (this.Sessions.size === 0)
        {
            this.Subscribe();
        }

        this.Sessions.add(Created);
        this.Owners.set(owner, Created);
        previous?.Terminate(TerminationReason.Superseded, "none");
        Created.Start();
        return Created;
    }

    /**
     * Forgets an ended session, unsubscribing from events after the last one.
     *
     * @category Lifecycle
     * @since 1.0.0
     */
    private Release(Ended: Session): void
    {
        this.Sessions.delete(Ended);
        const owner: string = `${ Ended.AddonId }\u0000${ Ended.PlayerId }`;
        if (this.Owners.get(owner) === Ended)
        {
            this.Owners.delete(owner);
        }

        if (this.Sessions.size === 0)
        {
            this.Unsubscribe?.();
            this.Unsubscribe = undefined;
        }
    }

    /**
     * The shared connection of an add-on.
     *
     * @category Getter
     * @since 1.0.0
     */
    private Link(AddonId: string, DisplayName: string): Link
    {
        let connection: Connection | undefined = this.Connections.get(AddonId);
        if (connection === undefined)
        {
            connection = new Connection(this.Host, AddonId, DisplayName);
            this.Connections.set(AddonId, connection);
        }

        return connection;
    }

    /**
     * Subscribes to leave, spawn, death and shutdown events.
     *
     * @category Subscription
     * @since 1.0.0
     */
    private Subscribe(): void
    {
        const each = (PlayerId: string, Apply: (session: Session) => void): void =>
        {
            for (const session of [ ...this.Sessions ])
            {
                if (session.PlayerId === PlayerId)
                {
                    Apply(session);
                }
            }
        };

        const events: NativeWorld.AfterEvents = this.Host.World.afterEvents;
        const leave = (Event: NativeWorld.PlayerLeave): void =>
            each(Event.playerId, (Left: Session): void => Left.PlayerLeft());
        const spawn = (Event: NativeWorld.PlayerSpawn): void =>
        {
            if (Event.initialSpawn)
            {
                each(Event.player.id, (Joined: Session): void => Joined.PlayerRejoined(Event.player));
            }
        };

        const die = (Event: NativeWorld.EntityDie): void =>
            each(Event.deadEntity.id, (Died: Session): void => Died.PlayerDied());
        const shutdown = (): void => this.Shutdown();
        events.playerLeave.subscribe(leave);
        events.playerSpawn.subscribe(spawn);
        events.entityDie.subscribe(die);
        this.Host.System.beforeEvents?.shutdown?.subscribe(shutdown);
        this.Unsubscribe = (): void =>
        {
            events.playerLeave.unsubscribe(leave);
            events.playerSpawn.unsubscribe(spawn);
            events.entityDie.unsubscribe(die);
            this.Host.System.beforeEvents?.shutdown?.unsubscribe(shutdown);
        };
    }
}
