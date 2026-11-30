/**
 * Verifies WidgetDemo trace isolation, ordering and deduplication without a client.
 *
 * @module @sorrell/widget-demo/Test/Latency.test
 *
 * @file      Latency.test.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* The test runner and mock infer fixture callback types. */
/* eslint-disable @typescript-eslint/typedef */

import * as Latency from "../Script/Latency.ts";
import { Marker } from "../Script/Keys.ts";
import assert from "node:assert/strict";
import test from "node:test";

test("trials keep the last completed tick even when unchanged samples and paint are omitted", (context) =>
{
    let tick = 10;
    Latency.Configure((): number => tick);
    const warn = context.mock.method(console, "warn", (): void => undefined);
    const trial = Latency.Begin("observer", "pause-quit");
    Latency.Sample("observer", undefined, null);
    Latency.Sample("unarmed", undefined, null);
    Latency.Paint("observer", "1/3", { hover: null });
    tick++;
    Latency.Sample("observer", undefined, null);
    Latency.Paint("observer", "1/3", { hover: null });
    tick++;
    Latency.Native("observer", "proxy", "proxy", undefined);
    Latency.Record("observer", "probe", { target: null });
    Latency.End("observer", "manual");
    Latency.Record("observer", "route");
    assert.deepEqual([ ...Latency.Viewers() ], []);

    const rows = warn.mock.calls.map(({ arguments: [ line ] }) =>
    {
        assert.ok(line.startsWith(`${Marker.Latency} `));
        return JSON.parse(line.slice(Marker.Latency.length + 1));
    });
    assert.deepEqual(rows.map((row) => [ row.trial, row.seq, row.tick, row.stage ]), [
        [ trial, 1, 10, "begin" ],
        [ trial, 2, 10, "tracker" ],
        [ trial, 3, 10, "particle-submit" ],
        [ trial, 4, 12, "native-use" ],
        [ trial, 5, 12, "probe" ],
        [ trial, 6, 12, "end" ]
    ]);
    assert.equal(rows[3].sampleTick, 11);
    assert.equal(rows[3].proxy, "proxy");
    assert.equal(rows[3].target, null);
});
