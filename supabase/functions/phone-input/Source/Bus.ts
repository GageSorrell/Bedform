/**
 * Cross-worker messaging. In production this is server-only private Realtime Broadcast: workers join
 * private channels with the service role, which no browser or BDS ever holds, and no message is
 * written to the database. Tests use an in-memory hub that connects simulated workers.
 *
 * @module @bedform/phone-input-relay/Bus
 *
 * @file      Bus.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import type { SessionState, TerminationReason } from "./Protocol.ts";

/**
 * The mutable part of a session that workers share after a durable change.
 *
 * @category Model
 * @since 1.0.0
 */
export interface ViewPatch
{
    readonly version: number;
    readonly state: SessionState;
    readonly paused: boolean;
    readonly idle: unknown;
    readonly idleDeadline: number | null;
    readonly graceDeadline: number | null;
    readonly ackedSeq: number;
}

/**
 * Messages between workers. `bds` and `phone` carry a frame for the endpoint subscribed to the topic;
 * the others update or end the receiving worker's view of a session.
 *
 * @category Model
 * @since 1.0.0
 */
export type BusMessage =
    | { readonly k: "bds"; readonly session: string; readonly frame: Readonly<Record<string, unknown>> }
    | { readonly k: "phone"; readonly session: string; readonly frame: Readonly<Record<string, unknown>> }
    | { readonly k: "end"; readonly session: string; readonly reason: TerminationReason }
    | { readonly k: "lease"; readonly id: string; readonly lease: string }
    | ({ readonly k: "sync"; readonly session: string } & ViewPatch)
    | { readonly k: "chunk_ack"; readonly session: string; readonly upload: string; readonly index: number }
    | { readonly k: "upload_result"; readonly session: string; readonly upload: string; readonly ok: boolean; readonly reason?: string; readonly attemptsLeft?: number }
    | { readonly k: "resync"; readonly session: string };

/**
 * Receives messages for one topic.
 *
 * @category Model
 * @since 1.0.0
 */
export type BusHandler = (Message: BusMessage) => void;

/**
 * Topic-based publish and subscribe. Delivery to a topic preserves each publisher's order, and a
 * worker receives its own messages.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Bus
{
    Subscribe(Topic: string, Handler: BusHandler): Promise<() => void>;
    Publish(Topic: string, Message: BusMessage): Promise<void>;
    Close(): Promise<void>;
}

/**
 * The topic a BDS connection's worker listens on.
 *
 * @category Getter
 * @since 1.0.0
 */
export const BdsTopic = (Connection: string): string => `phone-input:bds:${Connection}`;

/**
 * The topic a phone's worker listens on.
 *
 * @category Getter
 * @since 1.0.0
 */
export const PhoneTopic = (Session: string): string => `phone-input:phone:${Session}`;

/**
 * Connects in-memory buses, one per simulated worker. Delivery is synchronous and ordered.
 *
 * @category Model
 * @since 1.0.0
 */
export class MemoryHub
{
    private readonly topics: Map<string, Set<BusHandler>> = new Map();

    /** Every published message, for tests that inspect bus traffic. */
    public readonly published: { topic: string; message: BusMessage }[] = [];

    /**
     * A bus for one worker.
     *
     * @category Constructor
     * @since 1.0.0
     */
    public Bus(): Bus
    {
        const owned: Set<{ topic: string; handler: BusHandler }> = new Set();
        return {
            Subscribe: (Topic: string, Handler: BusHandler): Promise<() => void> =>
            {
                const handlers: Set<BusHandler> = this.topics.get(Topic) ?? new Set();
                handlers.add(Handler);
                this.topics.set(Topic, handlers);
                const entry = { topic: Topic, handler: Handler };
                owned.add(entry);
                return Promise.resolve((): void =>
                {
                    handlers.delete(Handler);
                    owned.delete(entry);
                });
            },
            Publish: (Topic: string, Message: BusMessage): Promise<void> =>
            {
                const copy: BusMessage = structuredClone(Message);
                this.published.push({ topic: Topic, message: copy });
                for (const handler of [ ...this.topics.get(Topic) ?? [] ])
                {
                    handler(structuredClone(copy));
                }

                return Promise.resolve();
            },
            Close: (): Promise<void> =>
            {
                for (const entry of owned)
                {
                    this.topics.get(entry.topic)?.delete(entry.handler);
                }

                owned.clear();
                return Promise.resolve();
            }
        };
    }
}

interface ChannelEntry
{
    readonly channel: RealtimeChannel;
    readonly ready: Promise<boolean>;
    readonly handlers: Set<BusHandler>;
    usedAt: number;
}

/**
 * Private Realtime Broadcast with the service role key. Channels are private and acknowledged; the
 * project must disallow public channel access and grant no Realtime policy to `anon` or
 * `authenticated`, so only the relay can join them (q56.2 verified that an anon client gets
 * CHANNEL_ERROR).
 *
 * @category Model
 * @since 1.0.0
 */
export class RealtimeBus implements Bus
{
    private readonly client: SupabaseClient;
    private readonly channels: Map<string, ChannelEntry> = new Map();

    /**
     * Creates the server-only Realtime client.
     *
     * @category Constructor
     * @since 1.0.0
     */
    public constructor(Url: string, ServiceRoleKey: string)
    {
        this.client = createClient(Url, ServiceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
    }

    /**
     * Joins the topic's private channel and delivers its messages to `Handler`.
     *
     * @category Subscription
     * @since 1.0.0
     */
    public async Subscribe(Topic: string, Handler: BusHandler): Promise<() => void>
    {
        const entry = this.Channel(Topic);
        entry.handlers.add(Handler);
        await entry.ready;
        return (): void =>
        {
            entry.handlers.delete(Handler);
        };
    }

    /**
     * Delivers to local subscribers, then broadcasts to other workers.
     *
     * @throws { Error } When the channel cannot be joined or the broadcast is not acknowledged.
     *
     * @category Publishing
     * @since 1.0.0
     */
    public async Publish(Topic: string, Message: BusMessage): Promise<void>
    {
        const entry = this.Channel(Topic);
        entry.usedAt = Date.now();
        for (const handler of [ ...entry.handlers ])
        {
            handler(structuredClone(Message));
        }

        if (!await entry.ready)
        {
            throw new Error("Realtime channel unavailable.");
        }

        const result: string = await entry.channel.send({ type: "broadcast", event: "m", payload: Message });
        if (result !== "ok")
        {
            throw new Error(`Realtime broadcast failed: ${result}`);
        }

        this.Prune();
    }

    /**
     * Leaves every channel.
     *
     * @category ResourceManagement
     * @since 1.0.0
     */
    public async Close(): Promise<void>
    {
        await Promise.all([ ...this.channels.values() ].map((Entry) => this.client.removeChannel(Entry.channel)));
        this.channels.clear();
    }

    private Channel(Topic: string): ChannelEntry
    {
        const existing = this.channels.get(Topic);
        if (existing !== undefined)
        {
            return existing;
        }

        const handlers: Set<BusHandler> = new Set();
        const channel: RealtimeChannel = this.client.channel(Topic, { config: { private: true, broadcast: { self: false, ack: true } } });
        channel.on("broadcast", { event: "m" }, ({ payload }) =>
        {
            for (const handler of [ ...handlers ])
            {
                handler(payload as BusMessage);
            }
        });
        const ready: Promise<boolean> = new Promise((Resolve) =>
        {
            channel.subscribe((Status) =>
            {
                if (Status === "SUBSCRIBED")
                {
                    Resolve(true);
                }
                else if (Status === "CHANNEL_ERROR" || Status === "TIMED_OUT" || Status === "CLOSED")
                {
                    Resolve(false);
                }
            });
        });
        const entry: ChannelEntry = { channel, ready, handlers, usedAt: Date.now() };
        this.channels.set(Topic, entry);
        return entry;
    }

    /** Leaves channels that nobody listens to and that were not used for a minute. */
    private Prune(): void
    {
        const cutoff: number = Date.now() - 60_000;
        for (const [ topic, entry ] of this.channels)
        {
            if (entry.handlers.size === 0 && entry.usedAt < cutoff)
            {
                this.channels.delete(topic);
                void this.client.removeChannel(entry.channel);
            }
        }
    }
}
