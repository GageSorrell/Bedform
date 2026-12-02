/**
 * Runs the relay tests against a private, throwaway Postgres cluster: initdb, Supabase's Data API
 * roles, the repository migrations in a template database, then `deno test`. Each test creates its
 * own database from the template. Needs PostgreSQL's server binaries on PATH or in `PG_BIN`.
 *
 * @module @bedform/phone-input-relay/Tool/Test
 *
 * @file      Test.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { fromFileUrl, join } from "jsr:@std/path@1.1.4";

const Root: string = fromFileUrl(new URL("..", import.meta.url));
const Migrations: string = fromFileUrl(new URL("../../../migrations", import.meta.url));
const Bin: string = Deno.env.get("PG_BIN") ?? "";
const Tool = (Name: string): string => Bin.length > 0 ? join(Bin, Name) : Name;

/** Runs a tool. The server inherits no pipes from `pg_ctl start`, so its output is not captured. */
async function Run(Command: string, Args: string[], Capture: boolean = true): Promise<void>
{
    const stdio: "piped" | "null" = Capture ? "piped" : "null";
    const output: Deno.CommandOutput = await new Deno.Command(Tool(Command), { args: Args, stdout: stdio, stderr: stdio }).output();
    if (!output.success)
    {
        if (Capture)
        {
            console.error(new TextDecoder().decode(output.stdout), new TextDecoder().decode(output.stderr));
        }

        throw new Error(`${Command} failed with exit code ${output.code}.`);
    }
}

async function Sql(Port: number, Database: string, Text: string): Promise<void>
{
    const file: string = await Deno.makeTempFile({ suffix: ".sql" });
    await Deno.writeTextFile(file, Text);
    try
    {
        await Run("psql", [ "-h", "127.0.0.1", "-p", String(Port), "-U", "postgres", "-d", Database, "-v", "ON_ERROR_STOP=1", "-q", "-f", file ]);
    }
    finally
    {
        await Deno.remove(file);
    }
}

function FreePort(): number
{
    const listener: Deno.TcpListener = Deno.listen({ hostname: "127.0.0.1", port: 0 });
    const port: number = (listener.addr as Deno.NetAddr).port;
    listener.close();
    return port;
}

const directory: string = await Deno.makeTempDir({ prefix: "phone-input-pg-" });
const data: string = join(directory, "data");
const port: number = FreePort();
let code: number = 1;
try
{
    await Run("initdb", [ "-D", data, "-U", "postgres", "--auth=trust", "-E", "UTF8", "--no-locale" ]);
    await Run("pg_ctl", [ "-D", data, "-o", `-p ${port} -c listen_addresses=127.0.0.1 -c max_connections=200 -c fsync=off`, "-l", join(directory, "log"), "-w", "start" ], false);
    await Sql(port, "postgres", `
        create role anon nologin;
        create role authenticated nologin;
        create role service_role nologin bypassrls;
        create role authenticator login noinherit;
        grant anon, authenticated, service_role to authenticator;
        create database phone_input_template;`);
    // The worst case a hosted project could present: global default grants to every Data API role.
    // The migration must still leave its schema unreachable.
    await Sql(port, "phone_input_template", `
        alter default privileges grant all on tables to public, anon, authenticated, service_role;
        alter default privileges grant all on sequences to public, anon, authenticated, service_role;
        alter default privileges grant execute on functions to public, anon, authenticated, service_role;
        alter default privileges grant usage on schemas to anon, authenticated, service_role;`);
    const files: string[] = [];
    for await (const entry of Deno.readDir(Migrations))
    {
        if (entry.isFile && entry.name.endsWith(".sql"))
        {
            files.push(entry.name);
        }
    }

    for (const file of files.sort())
    {
        await Sql(port, "phone_input_template", await Deno.readTextFile(join(Migrations, file)));
    }

    const status: Deno.CommandStatus = await new Deno.Command(Deno.execPath(), {
        args: [ "test", "--allow-all", ...Deno.args, ...(Deno.args.some((Argument) => Argument.endsWith(".ts")) ? [] : [ "Test/" ]) ],
        cwd: Root,
        env: { PHONE_INPUT_TEST_DATABASE: `postgres://postgres@127.0.0.1:${port}`, PHONE_INPUT_TEST_PSQL: Tool("psql") },
        stdout: "inherit",
        stderr: "inherit"
    }).spawn().status;
    code = status.code;
}
finally
{
    try
    {
        await Run("pg_ctl", [ "-D", data, "-m", "immediate", "-w", "stop" ]);
    }
    catch
    {
        // The cluster may never have started.
    }

    await Deno.remove(directory, { recursive: true }).catch(() => {});
}

Deno.exit(code);
