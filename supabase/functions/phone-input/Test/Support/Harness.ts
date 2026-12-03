/**
 * Test harness: simulated relay workers sharing one fresh Postgres database over an in-memory bus,
 * on a simulated clock, with scripted BDS and phone clients and a capturing logger.
 *
 * @module @bedform/phone-input-relay/Test/Support/Harness
 *
 * @file      Harness.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import postgres from "postgres";
import { type Address, CanonicalAddress } from "../../Source/Address.ts";
import { MemoryHub } from "../../Source/Bus.ts";
import { type RandomSource, SecureRandom } from "../../Source/Crypto.ts";
import { Limit, ProtocolVersion, type SessionKind, type TimingName } from "../../Source/Protocol.ts";
import { type LogFields, type Logger, Relay, type RelayLimits, type RelaySocket, type SocketHandle } from "../../Source/Relay.ts";
import { PostgresStore } from "../../Source/Store.ts";

/**
 * The simulated clock's starting time.
 *
 * @category Constant
 * @since 1.0.0
 */
export const Epoch: number = Date.UTC(2026, 11, 2, 12, 0, 0);

/**
 * A 32-byte test secret.
 *
 * @category Constant
 * @since 1.0.0
 */
export const TestSecret: Uint8Array = new Uint8Array(32).fill(7);

/**
 * A movable clock.
 *
 * @category Model
 * @since 1.0.0
 */
export class FakeClock
{
    public now: number = Epoch;

    /**
     * The current time.
     *
     * @category Getter
     * @since 1.0.0
     */
    public Now(): number
    {
        return this.now;
    }
}

/**
 * Records every log line.
 *
 * @category Model
 * @since 1.0.0
 */
export class CapturingLogger implements Logger
{
    public readonly records: { event: string; fields: LogFields }[] = [];

    /**
     * Records one line.
     *
     * @category Logging
     * @since 1.0.0
     */
    public Log(Event: "session_ended" | "fault", Fields: LogFields): void
    {
        this.records.push({ event: Event, fields: structuredClone(Fields) });
    }

    /**
     * The reasons of every logged session end, in order.
     *
     * @category Getter
     * @since 1.0.0
     */
    public get Ended(): string[]
    {
        return this.records.filter((Record) => Record.event === "session_ended").map((Record) => Record.fields.reason ?? "");
    }
}

/**
 * Frames a client received.
 *
 * @category Model
 * @since 1.0.0
 */
export type Received = Record<string, unknown>;

class Client implements RelaySocket
{
    public readonly frames: Received[] = [];
    public raw: string[] = [];
    public closed: { code: number; reason: string } | undefined;
    public handle: SocketHandle | undefined;

    public constructor(protected readonly harness: Harness) {}

    public Send(Text: string): void
    {
        if (this.closed === undefined)
        {
            this.raw.push(Text);
            this.frames.push(JSON.parse(Text) as Received);
        }
    }

    public Close(Code: number, Reason: string): void
    {
        this.closed ??= { code: Code, reason: Reason };
    }

    /** Sends a frame and waits for every worker to settle. */
    public async Send$(Frame: Record<string, unknown> | string): Promise<void>
    {
        if (this.closed === undefined)
        {
            this.handle?.Message(typeof Frame === "string" ? Frame : JSON.stringify(Frame));
        }

        await this.harness.Settle();
    }

    /** Drops the socket from the client side. */
    public async Drop(Code: number = 1006): Promise<void>
    {
        if (this.closed === undefined)
        {
            this.closed = { code: Code, reason: "client" };
            this.handle?.Closed(Code);
        }

        await this.harness.Settle();
    }

    /** Frames of one type. */
    public Of(Type: string): Received[]
    {
        return this.frames.filter((Frame) => Frame.type === Type);
    }

    /** The last frame of one type. */
    public Last(Type: string): Received | undefined
    {
        return this.Of(Type).at(-1);
    }

    /** Statuses with a given status value. */
    public Statuses(Status: string): Received[]
    {
        return this.frames.filter((Frame) => Frame.type === "status" && Frame.status === Status);
    }
}

/**
 * A scripted BDS endpoint.
 *
 * @category Model
 * @since 1.0.0
 */
export class BdsClient extends Client
{
    public connection: string | undefined;
    public resume: string | undefined;

    /** Sends `hello` (optionally resuming). */
    public async Hello(AddonId: string = "bedform:test", AddonName: string = "Test Add-on", Resume?: string, Sessions?: string[]): Promise<void>
    {
        await this.Send$({ type: "hello", v: ProtocolVersion, addonId: AddonId, addonName: AddonName, ...(Resume === undefined ? {} : { resume: Resume }), ...(Sessions === undefined ? {} : { sessions: Sessions }) });
        const welcome: Received | undefined = this.Last("welcome") ?? this.Last("resumed");
        this.connection = welcome?.connection as string | undefined;
        this.resume = (this.Last("welcome")?.resume as string | undefined) ?? Resume;
    }

    /** Opens a session and returns `opened` (or throws). */
    public async Open(Player: string, Kind: SessionKind = "keyboard", Extra: Record<string, unknown> = {}): Promise<{ session: string; code: string; frame: Received }>
    {
        const ref: string = crypto.randomUUID();
        await this.Send$({ type: "open", ref, player: Player, kind: Kind, ...Extra });
        const frame: Received | undefined = this.frames.find((Frame) => Frame.ref === ref);
        if (frame?.type !== "opened")
        {
            throw new Error(`open failed: ${JSON.stringify(frame)}`);
        }

        return { session: frame.session as string, code: frame.code as string, frame };
    }

    /** Frames for one session. */
    public For(Session: string, Type?: string): Received[]
    {
        return this.frames.filter((Frame) => Frame.session === Session && (Type === undefined || Frame.type === Type));
    }

    /** The termination reason BDS saw for a session. */
    public Reason(Session: string): string | undefined
    {
        return this.For(Session, "status").find((Frame) => Frame.status === "terminated")?.reason as string | undefined;
    }
}

/**
 * A scripted phone page.
 *
 * @category Model
 * @since 1.0.0
 */
export class PhoneClient extends Client
{
    public session: string | undefined;
    public token: string | undefined;
    public proof: string | undefined;
    private seq: number = 0;

    /** Claims a code. */
    public async Claim(Code: string, Acknowledged?: boolean): Promise<void>
    {
        await this.Send$({ type: "claim", v: ProtocolVersion, code: Code, ...(Acknowledged === undefined ? {} : { acknowledged: Acknowledged }) });
        const claimed: Received | undefined = this.Last("claimed");
        this.session = claimed?.session as string | undefined;
        this.token = claimed?.resume as string | undefined;
        this.proof = claimed?.proof as string | undefined;
    }

    /** Resumes with a token. */
    public async Resume(Token: string): Promise<void>
    {
        await this.Send$({ type: "resume", v: ProtocolVersion, token: Token });
        const resumed: Received | undefined = this.Last("resumed");
        this.session = resumed?.session as string | undefined;
        this.token = Token;
        this.seq = Math.max(this.seq, Number(resumed?.ackedSeq ?? 0));
    }

    /** Sends a text snapshot with the next sequence number and returns it. */
    public async Text(Text: string, Resync?: boolean): Promise<number>
    {
        const seq: number = ++this.seq;
        await this.Send$({ type: "text", seq, text: Text, ...(Resync === undefined ? {} : { resync: Resync }) });
        return seq;
    }

    /** Sends a key action with the next sequence number and returns it. */
    public async Key(Key: string, Modifiers: { ctrl?: boolean; alt?: boolean } = {}): Promise<number>
    {
        const seq: number = ++this.seq;
        await this.Send$({ type: "key", seq, key: Key, ...Modifiers });
        return seq;
    }

    /** Sets the next sequence number. */
    public SetSeq(Seq: number): void
    {
        this.seq = Seq;
    }

    /** The termination reason the phone saw. */
    public get Reason(): string | undefined
    {
        return this.Statuses("terminated").at(-1)?.reason as string | undefined;
    }
}

/**
 * Options for {@link Harness.Create}.
 *
 * @category Model
 * @since 1.0.0
 */
export interface HarnessOptions
{
    readonly workers?: number;
    readonly limits?: Partial<RelayLimits>;
    readonly random?: RandomSource;
}

/**
 * Simulated workers over one fresh database.
 *
 * @category Model
 * @since 1.0.0
 */
export class Harness
{
    public readonly clock: FakeClock = new FakeClock();
    public readonly logger: CapturingLogger = new CapturingLogger();
    public readonly hub: MemoryHub = new MemoryHub();
    public readonly relays: Relay[] = [];
    public readonly stores: PostgresStore[] = [];
    public readonly sql: postgres.Sql;
    private readonly database: string;
    private readonly admin: postgres.Sql;

    private constructor(Admin: postgres.Sql, Database: string, Url: string, Options: HarnessOptions)
    {
        this.admin = Admin;
        this.database = Database;
        this.sql = postgres(Url, { max: 4, onnotice: () => {} });
        for (let Index = 0; Index < (Options.workers ?? 2); Index++)
        {
            const store: PostgresStore = new PostgresStore(Url, { resumeWindowMs: Limit.ResumeWindowMs, leaseTtlMs: Options.limits?.LeaseTtlMs ?? 15_000 }, 6);
            this.stores.push(store);
            this.relays.push(new Relay({
                Store: store,
                Bus: this.hub.Bus(),
                Clock: this.clock,
                Logger: this.logger,
                Random: Options.random ?? SecureRandom,
                Secret: TestSecret,
                PublicUrl: "https://bedform.dev/pair/",
                Limits: Options.limits
            }));
        }
    }

    /**
     * Creates a database from the migrated template and starts the workers.
     *
     * @throws { Error } Outside `deno task test`, which provides the database.
     *
     * @category Constructor
     * @since 1.0.0
     */
    public static async Create(Options: HarnessOptions = {}): Promise<Harness>
    {
        const base: string | undefined = Deno.env.get("PHONE_INPUT_TEST_DATABASE");
        if (base === undefined)
        {
            throw new Error("Run the relay tests with `deno task test`, which starts a private Postgres cluster.");
        }

        const admin: postgres.Sql = postgres(`${base}/postgres`, { max: 1, onnotice: () => {} });
        const database: string = `t_${crypto.randomUUID().replace(/-/gu, "")}`;
        await admin.unsafe(`create database ${database} template phone_input_template`);
        return new Harness(admin, database, `${base}/${database}`, Options);
    }

    /** A gateway address. */
    public static Ip(Text: string): Address
    {
        const address: Address | undefined = CanonicalAddress(Text);
        if (address === undefined)
        {
            throw new Error(Text);
        }

        return address;
    }

    /**
     * Connects a BDS client to worker `Worker`.
     *
     * @category Constructor
     * @since 1.0.0
     */
    public Bds(Worker: number = 0, Ip: string = "203.0.113.10"): BdsClient
    {
        const client: BdsClient = new BdsClient(this);
        client.handle = this.Relay(Worker).AttachBds(client, Harness.Ip(Ip));
        return client;
    }

    /**
     * Connects a phone client to worker `Worker`.
     *
     * @category Constructor
     * @since 1.0.0
     */
    public Phone(Worker: number = 1, Ip: string = "198.51.100.20"): PhoneClient
    {
        const client: PhoneClient = new PhoneClient(this);
        client.handle = this.Relay(Worker).AttachPhone(client, Harness.Ip(Ip));
        return client;
    }

    /**
     * Worker `Index`.
     *
     * @category Getter
     * @since 1.0.0
     */
    public Relay(Index: number): Relay
    {
        const relay: Relay | undefined = this.relays[Index % this.relays.length];
        if (relay === undefined)
        {
            throw new Error("no relay");
        }

        return relay;
    }

    /**
     * Waits until no worker has queued work.
     *
     * @category Scheduling
     * @since 1.0.0
     */
    public async Settle(): Promise<void>
    {
        for (let Quiet = 0; Quiet < 3;)
        {
            await Promise.all(this.relays.map((Relay) => Relay.Settle()));
            await new Promise((Resolve) => setTimeout(Resolve, 0));
            Quiet = this.relays.some((Relay) => Relay.Busy) ? 0 : Quiet + 1;
        }
    }

    /**
     * Moves the clock by `Ms` in steps of at most `Step`, ticking every worker at each step.
     *
     * @category Scheduling
     * @since 1.0.0
     */
    public async Advance(Ms: number, Step: number = 1_000): Promise<void>
    {
        const end: number = this.clock.now + Ms;
        while (this.clock.now < end)
        {
            this.clock.now = Math.min(end, this.clock.now + Step);
            await this.Tick();
        }
    }

    /**
     * Ticks every worker once at the current time.
     *
     * @category Scheduling
     * @since 1.0.0
     */
    public async Tick(): Promise<void>
    {
        await this.Settle();
        for (const relay of this.relays)
        {
            await relay.Tick();
        }

        await this.Settle();
    }

    /**
     * Connects BDS, opens a session, claims it on a phone and approves it.
     *
     * @category Constructor
     * @since 1.0.0
     */
    public async Paired(Kind: SessionKind = "keyboard", Extra: Record<string, unknown> = {}, Workers: [ number, number ] = [ 0, 1 ]): Promise<{ bds: BdsClient; phone: PhoneClient; session: string; code: string }>
    {
        const bds: BdsClient = this.Bds(Workers[0]);
        await bds.Hello();
        const { session, code } = await bds.Open("player-1", Kind, Extra);
        const phone: PhoneClient = this.Phone(Workers[1]);
        await phone.Claim(code, Kind === "image" ? true : undefined);
        await bds.Send$({ type: "approve", session });
        return { bds, phone, session, code };
    }

    /**
     * A session row straight from Postgres.
     *
     * @category Query
     * @since 1.0.0
     */
    public async Row(Session: string): Promise<Record<string, unknown> | undefined>
    {
        const [ row ] = await this.sql<Record<string, unknown>[]>`select * from phone_input.session where id = ${Session}::uuid`;
        return row;
    }

    /**
     * Every row of every table in the private schema, as text, for leak checks.
     *
     * @category Query
     * @since 1.0.0
     */
    public async Dump(): Promise<string>
    {
        const tables = await this.sql<{ table_name: string }[]>`
            select table_name from information_schema.tables where table_schema = 'phone_input' and table_type = 'BASE TABLE'`;
        let text: string = "";
        for (const { table_name } of tables)
        {
            const rows = await this.sql.unsafe(`select * from phone_input.${table_name}`);
            text += JSON.stringify(rows);
        }

        return text;
    }

    /**
     * Stops the workers and drops the database.
     *
     * @category ResourceManagement
     * @since 1.0.0
     */
    public async Close(): Promise<void>
    {
        await this.Settle();
        await Promise.all(this.relays.map((Relay) => Relay.Shutdown()));
        await Promise.all(this.stores.map((Store) => Store.Close()));
        await this.sql.end({ timeout: 5 });
        await this.admin.unsafe(`drop database if exists ${this.database} with (force)`);
        await this.admin.end({ timeout: 5 });
    }
}

/**
 * Shortened timing for an `open` frame.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Timing(Values: Partial<Record<TimingName, number>>): { timing: Partial<Record<TimingName, number>> }
{
    return { timing: Values };
}

/**
 * Runs `Body` with a fresh harness and always closes it.
 *
 * @category Scheduling
 * @since 1.0.0
 */
export async function WithHarness(Body: (Harness: Harness) => Promise<void>, Options: HarnessOptions = {}): Promise<void>
{
    const harness: Harness = await Harness.Create(Options);
    try
    {
        await Body(harness);
    }
    finally
    {
        await harness.Close();
    }
}
