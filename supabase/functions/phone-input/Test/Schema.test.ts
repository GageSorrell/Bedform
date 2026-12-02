/**
 * Private schema tests: no Data API role can reach any object, every function pins its search path
 * and runs as its caller, and the transitions enforce their invariants. The test cluster applies the
 * migration over global default grants to every role, the worst case a hosted project could present.
 *
 * @module @bedform/phone-input-relay/Test/Schema.test
 *
 * @file      Schema.test.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1.0.19";
import { WithHarness } from "./Support/Harness.ts";

const Roles: readonly string[] = [ "public", "anon", "authenticated", "service_role", "authenticator" ];

Deno.test("no Data API role holds any privilege on the schema or anything in it", () => WithHarness(async (H) =>
{
    const objects = await H.sql<{ name: string; kind: string; acl: string | null }[]>`
        select c.relname as name, c.relkind::text as kind, c.relacl::text as acl
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'phone_input' and c.relkind in ('r', 'v', 'S', 'm', 'p')
        union all
        select p.proname, 'f', p.proacl::text
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'phone_input'
        union all
        select n.nspname, 'n', n.nspacl::text from pg_namespace n where n.nspname = 'phone_input'`;
    assert(objects.length > 30, `${objects.length} objects`);
    for (const object of objects)
    {
        // An ACL lists only its owner, so no grant to anyone else survives.
        const entries = (object.acl ?? "").replace(/^\{|\}$/gu, "").split(",").filter((Entry) => Entry.length > 0);
        for (const entry of entries)
        {
            assert(entry.startsWith("postgres="), `${object.kind} ${object.name}: ${entry}`);
        }

        assert(object.acl !== null, `${object.kind} ${object.name} has default privileges`);
    }

    for (const role of Roles.filter((Role) => Role !== "public"))
    {
        const [ usage ] = await H.sql<{ ok: boolean }[]>`select has_schema_privilege(${role}, 'phone_input', 'usage') as ok`;
        assertEquals(usage?.ok, false, role);
        for (const statement of [ "select * from phone_input.session", "select phone_input.operator_revoke(gen_random_uuid())", "select phone_input.set_public_admission(false)" ])
        {
            const failure: Error | undefined = await H.sql.begin(async (Transaction) =>
            {
                await Transaction.unsafe(`set local role ${role}`);
                await Transaction.unsafe(statement);
            }).then(() => undefined, (Failure: Error) => Failure);
            assert(failure !== undefined && /permission denied/u.test(failure.message), `${role}: ${statement}: ${failure?.message}`);
        }
    }

    const [ admission ] = await H.sql<{ public_admission: boolean }[]>`select public_admission from phone_input.settings`;
    assertEquals(admission?.public_admission, true);
}));

Deno.test("every function pins an empty search path and none is SECURITY DEFINER", () => WithHarness(async (H) =>
{
    const functions = await H.sql<{ name: string; definer: boolean; config: string[] | null }[]>`
        select p.proname as name, p.prosecdef as definer, p.proconfig as config
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'phone_input'`;
    assert(functions.length > 20);
    for (const fn of functions)
    {
        assertEquals(fn.definer, false, fn.name);
        assert((fn.config ?? []).some((Setting) => Setting === `search_path=""` || Setting === "search_path=''"), `${fn.name}: ${fn.config}`);
    }
}));

Deno.test("the transitions enforce their invariants: one terminal reason, consistent terminal rows", () => WithHarness(async (H) =>
{
    const { session } = await H.Paired();
    const [ first ] = await H.sql<{ ended: boolean }[]>`select phone_input.operator_revoke(${session}::uuid) as ended`;
    const [ second ] = await H.sql<{ ended: boolean }[]>`select phone_input.end_session(${session}::uuid, 'player_died', now()) as ended`;
    assertEquals(first?.ended, true);
    assertEquals(second?.ended, false);
    assertEquals((await H.Row(session))?.terminal_reason, "operator_revoked");

    // A terminal row cannot hold credentials again, and a live row cannot carry a reason.
    await assertRejects(() => H.sql`update phone_input.session set code_digest = 'x' where id = ${session}::uuid`);
    await assertRejects(() => H.sql`update phone_input.session set state = 'approved' where id = ${session}::uuid`);

    // The session view never exposes digests.
    const columns = await H.sql<{ column_name: string }[]>`
        select column_name from information_schema.columns where table_schema = 'phone_input' and table_name = 'session_view'`;
    assert(columns.length > 0);
    for (const { column_name } of columns)
    {
        assert(!column_name.includes("digest"), column_name);
    }
}));
