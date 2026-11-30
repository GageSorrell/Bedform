// Drives the actual host and renderer through a disposable native BDS world.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs/promises";
import { createConnection } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import pngjs from "pngjs";
import * as Input from "../../../../ServerGameTest/Source/Input.ts";
import * as InputAction from "../../../../ServerGameTest/Source/InputAction.ts";
import { HostPeer, eventually } from "./HostPeer.mjs";

const readJson = async path => JSON.parse(await fs.readFile(path, "utf8"));
const writeJson = (path, value) => fs.writeFile(path, JSON.stringify(value, null, 2), { flag: "wx" });
const distance = (left, right) => Math.hypot(left.x - right.x, left.z - right.z);

function rendererControl(endpoint, cmd, fields = {}) {
    return new Promise((resolve, reject) => {
        const socket = createConnection({ port: endpoint.port, host: "127.0.0.1", signal: AbortSignal.timeout(12000) });
        const lines = createInterface({ input: socket });
        socket.once("error", reject);
        socket.once("connect", () => socket.write(JSON.stringify({ id: 1, token: endpoint.token, cmd, ...fields }) + "\n"));
        lines.once("line", line => {
            socket.destroy();
            try {
                const reply = JSON.parse(line);
                assert.equal(reply.id, 1);
                assert.ok(reply.ok, `${cmd}: ${JSON.stringify(reply.error)}`);
                resolve(reply.result);
            } catch (error) {
                reject(error);
            }
        });
        socket.once("close", () => reject(Error(`Renderer closed control before answering ${cmd}`)));
    });
}

async function rendererEndpoint(runs, runId) {
    const root = join(runs, `run-${runId}`);
    const session = (await fs.readdir(root)).find(name => name.startsWith("session-"));
    const directory = join(root, session);
    const profile = (await fs.readdir(directory)).find(name => name.startsWith("profile-"));
    return readJson(join(directory, profile, "control.json"));
}

async function capture(client, evidence, name) {
    const path = join(evidence, `${name}.png`);
    return eventually(async () => {
        await rendererControl(client, "screenshot", { path });
        const { data, width, height } = pngjs.PNG.sync.read(await fs.readFile(path));
        const colors = new Set();
        for (let index = 0; index < data.length && colors.size < 64; index += 4) {
            if (data[index + 3] > 0) colors.add(data.readUInt32BE(index) >>> 8);
        }
        return { path, width, height, sampledColors: colors.size };
    }, frame => frame.sampledColors === 64, `${name} renderer frame`);
}

function exited(pid) {
    try { process.kill(pid, 0); return false; }
    catch (error) { if (error.code === "ESRCH") return true; throw error; }
}

export async function QualifyLiveRenderer(options) {
    const { mcp, renderer, assets, evidence, port, token, compatibility, runId, standalone, gameTest, act, reports, stopServer } = options;
    const runs = join(evidence, "runs");
    const bridgeEndpoint = join(evidence, "bridge-endpoint.json");
    const scriptEndpoint = join(evidence, "script-endpoint.json");
    const config = join(evidence, "automation-host.json");
    await fs.mkdir(runs);
    await writeJson(bridgeEndpoint, { v: 1, host: "127.0.0.1", port, token, role: "bridge", compatibility });
    await writeJson(config, { compatibility: "compatibility.json", bridgeEndpoint, rendererExecutable: renderer,
        assets, runDirectory: runs, scriptEndpoints: [scriptEndpoint], shutdownOnStdinClose: true });
    const processHandle = spawn(mcp, ["--automation-host", config], { windowsHide: true });
    const closed = once(processHandle, "close");
    void closed.catch(() => {});
    let stdout = "";
    let stderr = "";
    let host;
    let sampleId = 0;
    let completed = false;
    const proof = { passed: false, sessions: [], frames: [], gameplay: {}, forms: [] };
    processHandle.stdout.on("data", bytes => { stdout += bytes; });
    processHandle.stderr.on("data", bytes => { stderr += bytes; });

    function report(stage) {
        return eventually(() => {
            const records = reports();
            const error = records.find(record => record.stage === "formError");
            assert.ok(!error, error?.message);
            return records.findLast(record => record.stage === stage);
        }, Boolean, stage);
    }
    function sample() {
        const name = `sample ${++sampleId}`;
        act(name);
        return report(name);
    }
    const observe = async (session) => {
        const value = await host.call("Observe", { session });
        return { tick: value.observed.tick, ...Object.fromEntries(value.facts.map(({ fact, value }) => [fact.name, value])) };
    };
    const state = session => host.call("State", { session });

    try {
        const endpoint = await eventually(async () => {
            assert.equal(processHandle.exitCode, null, stderr);
            return readJson(scriptEndpoint).catch(error => error.code === "ENOENT" ? undefined : Promise.reject(error));
        }, Boolean, "production automation host");
        host = new HostPeer(endpoint.port, endpoint.token);
        await host.error("Capabilities", {}, "Unauthorized");
        assert.equal((await host.call("Hello", { role: "script", compatibility })).role, "host");

        async function attach(entityId, mode) {
            const rendererRun = `${runId}-${mode}`;
            const expected = mode === "hidden" ? {} : { renderer: mode };
            const attachment = await host.call("Attach", { runId: rendererRun, entityId, ...expected }, { timeoutMs: 90000 });
            const { session } = attachment.state;
            assert.equal(session.player.entityId, entityId);
            assert.equal(attachment.state.renderer, mode);
            assert.equal(attachment.packets, undefined);
            const control = await rendererEndpoint(runs, rendererRun);
            const read = () => rendererControl(control, "state");
            const frames = await eventually(read, value => value.in_world === true && value.chunks?.loaded_columns > 0,
                `${mode} renderer terrain`, 25000);
            assert.equal(frames.window_visible, mode === "visible");
            proof.sessions.push({ session, pid: control.pid, windowVisible: frames.window_visible, chunks: frames.chunks });
            return { session, control, read };
        }

        const left = await attach(standalone, "hidden");
        const right = await attach(gameTest, "visible");
        assert.equal(left.session.player.spawn, "standalone");
        assert.equal(right.session.player.spawn, "gameTest");
        assert.notEqual(left.control.pid, right.control.pid);
        assert.ok(left.control.token !== right.control.token, "Renderer credentials must be distinct");
        assert.deepEqual((await sample()).players.map(player => player.id).sort(), [standalone, gameTest].sort());
        act("title");
        for (const client of [left, right]) {
            const name = client === left ? "Hidden standalone" : "Visible GameTest";
            await eventually(client.read, value => value.hud?.title === name, name);
            proof.frames.push(await capture(client.control, evidence, name.replace(" ", "-")));
        }

        const native = await host.call("AcquireLease", { session: left.session, owner: "native" });
        await host.error("AcquireLease", { session: left.session, owner: "virtual" }, "LeaseBusy");
        await host.call("ReleaseLease", { session: left.session, lease: native });
        let lease = await host.call("AcquireLease", { session: left.session, owner: "virtual" });
        const dispatch = command => host.call("DispatchInput", { session: left.session, lease, command: Input.Serialize(command) });
        const clickAt = async ([x, y], command = Input.Press(Input.MouseButton("left"))) => {
            await dispatch(Input.Press(Input.Pointer(x, y)));
            await dispatch(command);
        };
        const action = key => Input.Action(key);
        const press = key => dispatch(Input.Press(action(key)));
        const hold = key => dispatch(Input.Hold(action(key)));
        const release = key => dispatch(Input.Release(action(key)));
        const otherBefore = await observe(right.session);
        const start = await observe(left.session);
        const { applied } = await dispatch(Input.Press(Input.Look(30, 0)));
        assert.ok(applied.tick > start.tick, "Default press acknowledgement advances the server tick");
        const looked = await eventually(() => observe(left.session), value => Math.abs(value.yaw - start.yaw) > 5, "server-observed look");
        await hold(InputAction.MoveForward);
        const moved = await eventually(() => observe(left.session), value => distance(value, looked) > 0.08, "held movement");
        await release(InputAction.MoveForward);
        const stopped = await eventually(sample, value => value.onGround, "stopped on terrain");
        assert.equal((await observe(right.session)).yaw, otherBefore.yaw);
        assert.ok(distance(await observe(right.session), otherBefore) < 0.01);
        await hold(InputAction.Sneak);
        const sneaked = await eventually(sample, value => value.sneaking, "native sneak state");
        await release(InputAction.Sneak);
        await eventually(sample, value => !value.sneaking, "native sneak release");
        await hold(InputAction.MoveForward);
        await hold(InputAction.Sprint);
        const sprinted = await eventually(sample, value => value.sprinting, "native sprint state");
        await dispatch(Input.ReleaseAll());
        await eventually(sample, value => !value.sprinting && value.onGround, "native sprint release");
        const floor = (await sample()).position.y;
        await press(InputAction.Jump);
        const jumped = await eventually(sample, value => value.position.y > floor + 0.05, "native jump");
        await eventually(sample, value => value.onGround, "jump landing");
        proof.gameplay = { applied, looked, moved, stopped, sneaked, sprinted, jumped };

        await press(InputAction.Use);
        proof.gameplay.used = await eventually(sample, value => value.first === 3, "server item use and inventory consumption");
        act("attackTarget");
        await report("attackTarget");
        await press(InputAction.Attack);
        proof.gameplay.attacked = await eventually(sample, value => value.hits > 0, "native hit event");

        await press(InputAction.Hotbar2);
        await eventually(sample, value => value.slot === 1, "server selected hotbar slot");
        await press(InputAction.Drop);
        proof.gameplay.dropped = await eventually(sample, value => value.second === 2, "server drop and inventory settlement");
        await press(InputAction.Inventory);
        const inventory = await eventually(left.read, value => value.inventory?.ready
            && [1, 9].every(slot => value.inventory.player_slots.some(cell => cell.slot === slot)), "rendered inventory");
        proof.frames.push(await capture(left.control, evidence, "inventory"));
        for (const slot of [1, 9]) {
            await clickAt(inventory.inventory.player_slots.find(cell => cell.slot === slot).point);
        }
        proof.gameplay.inventorySettled = await eventually(sample,
            value => value.second === 0 && value.transferred === 2, "server inventory transaction settlement");
        await eventually(left.read, value => value.inventory?.pending_requests === 0, "renderer received inventory acknowledgement");
        await press(InputAction.Cancel);
        await eventually(left.read, value => !value.screens.some(screen => screen.includes("Inventory")), "inventory close");

        const click = async (control, command) => {
            const [x0, y0, x1, y1] = control.bounds;
            await clickAt([(x0 + x1) / 2, (y0 + y1) / 2], command);
        };
        const form = () => eventually(left.read,
            value => value.data_driven_form?.title === "Native renderer fixture" && value.data_driven_form.controls.length > 0,
            "painted DDUI controls");
        const formClosed = count => eventually(() => {
            const records = reports();
            const error = records.find(record => record.stage === "formError");
            assert.ok(!error, error?.message);
            return records.filter(record => record.stage === "formClosed")[count - 1];
        }, Boolean, "server form closure");
        act("form");
        const firstForm = (await form()).data_driven_form;
        const textField = firstForm.controls.find(control => control.kind === "text_field");
        assert.ok(textField);
        assert.ok(!firstForm.controls.some(control => control.kind === "button"), "Submit initially lies beyond the scroll viewport");
        assert.equal((await right.read()).data_driven_form, null);
        await click(textField, Input.Press(Input.MouseButton("left")));
        await eventually(left.read, value => value.data_driven_form?.editing === textField.index, "DDUI text focus");
        const modalStart = await observe(left.session);
        await hold(InputAction.MoveForward);
        await dispatch(Input.Press(Input.Text("edited by renderer")));
        await release(InputAction.MoveForward);
        assert.ok(distance(await observe(left.session), modalStart) < 0.02, "DDUI owns gameplay input");
        proof.frames.push(await capture(left.control, evidence, "ddui-edited"));
        await host.call("SetBindings", { session: left.session, bindings: Input.SerializeBindings([
            Input.Bind(InputAction.Confirm, Input.MouseButton("left"))
        ]) });
        const submit = await eventually(async () => {
            await dispatch(Input.Press(Input.Wheel(0, -4)));
            return (await left.read()).data_driven_form?.controls.find(control => control.kind === "button");
        }, Boolean, "scrolling reveals the rendered DDUI submit button");
        await click(submit, Input.Press(action(InputAction.Confirm)));
        const submitted = await formClosed(1);
        assert.equal(submitted.submitted, true);
        assert.equal(submitted.text, "edited by renderer");
        proof.forms.push(submitted);
        act("form");
        await form();
        await press(InputAction.Cancel);
        const cancelled = await formClosed(2);
        assert.equal(cancelled.submitted, false);
        assert.equal(cancelled.text, "");
        proof.forms.push(cancelled);

        await hold(InputAction.MoveForward);
        await host.call("ReleaseLease", { session: left.session, lease });
        await host.error("DispatchInput", { session: left.session, lease, command: Input.Serialize(Input.ReleaseAll()) }, "LeaseLost");
        const nativeBefore = await observe(left.session);
        act("nativeMove");
        await report("nativeMove");
        proof.gameplay.native = await eventually(() => observe(left.session), value => distance(nativeBefore, value) > 0.08,
            "native movement after virtual lease release");
        lease = await host.call("AcquireLease", { session: left.session, owner: "virtual" });
        act("death");
        await eventually(() => state(left.session), value => !value.alive && !value.lease, "death revokes virtual input");
        act("respawn");
        await eventually(() => state(left.session), value => value.alive && value.phase === "ready", "same actor respawn");
        await host.call("AcquireLease", { session: left.session, owner: "virtual" });
        act("nether");
        await eventually(() => state(left.session), value => value.dimension === "nether" && !value.lease, "dimension revokes lease");
        assert.equal((await host.call("Detach", { session: left.session })).endReason, "detached");
        await eventually(() => exited(left.control.pid), Boolean, "detached renderer exit");
        assert.ok((await sample()).players.some(player => player.id === standalone));
        act("endTest");
        await eventually(() => state(right.session), value => value.endReason === "testEnded", "GameTest renderer teardown");
        await eventually(() => exited(right.control.pid), Boolean, "GameTest renderer exit");
        await stopServer();
        completed = true;
    } finally {
        processHandle.stdin.end();
        const timer = setTimeout(() => processHandle.kill(), 15000);
        try {
            const [code] = await closed;
            assert.equal(code, 0, stderr);
            assert.equal(stdout, "");
            proof.passed = completed;
        } finally {
            clearTimeout(timer);
            await Promise.all([bridgeEndpoint, scriptEndpoint].map(path => fs.rm(path, { force: true })));
            await fs.writeFile(join(evidence, "automation-host.log"), stderr);
            await writeJson(join(evidence, "live-renderer-results.json"), { ...proof, operations: host?.requests ?? [] });
        }
    }
}
