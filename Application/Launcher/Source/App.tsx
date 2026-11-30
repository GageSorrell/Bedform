/**
 * Foundation launcher view, built from `@bedform/ui` components: connects to the core, shows its
 * description, runs the diagnostic task with live progress, and runs the end-to-end self-test when the
 * host requests it. The full Bedrock-inspired interface replaces this view later.
 *
 * @module @bedform/application/App
 *
 * @file      App.tsx
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import {
    Body1,
    Button,
    Caption1Strong,
    Card,
    Container,
    ProgressBar,
    Subtitle1,
    Text,
    Title1
} from "@bedform/ui";
import type { CoreDescription, EventMessage, OperationProgress } from "./Contract/Protocol.ts";
import { LauncherBridge, OperationFailure } from "./Bridge.ts";
import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";
import { createTauriTransport } from "./TauriTransport.ts";
import { runSelfTest } from "./SelfTest.ts";

/**
 * Formats a rejection for display, showing the structured code when there is one.
 *
 * @category Formatting
 * @since 1.0.0
 */
function describeError(error: unknown): string
{
    if (error instanceof OperationFailure)
    {
        return `${ error.failure.code }: ${ error.failure.message }`;
    }

    return error instanceof Error ? error.message : String(error);
}

/**
 * Summarizes a task event as one log line.
 *
 * @category Formatting
 * @since 1.0.0
 */
function formatEvent(event: EventMessage): string
{
    switch (event.type)
    {
        case "progress":
            return `#${ String(event.sequence) } progress ${ event.progress.message }`;

        case "failed":
            return `#${ String(event.sequence) } failed ${ event.error.code }`;

        default:
            return `#${ String(event.sequence) } ${ event.type }`;
    }
}

/**
 * The launcher's root component.
 *
 * @category Components
 * @since 1.0.0
 */
export function App(): ReactElement
{
    const bridge = useRef<LauncherBridge | undefined>(undefined);
    const [ core, setCore ] = useState<CoreDescription | undefined>(undefined);
    const [ error, setError ] = useState<string | undefined>(undefined);
    const [ busy, setBusy ] = useState(false);
    const [ progress, setProgress ] = useState<OperationProgress | undefined>(undefined);
    const [ log, setLog ] = useState<Array<string>>([]);

    useEffect(() =>
    {
        let cancelled = false;
        const start = async (): Promise<void> =>
        {
            const connected = await LauncherBridge.connect(createTauriTransport());
            if (cancelled)
            {
                connected.dispose();
                return;
            }

            bridge.current = connected;
            const session = await connected.session();
            if (session.selfTest)
            {
                await connected.reportSelfTest({ ...await runSelfTest(connected) });
                return;
            }

            setCore(await connected.query("core.describe", {}));
        };

        start().catch((reason: unknown) =>
        {
            setError(describeError(reason));
        });
        return (): void =>
        {
            cancelled = true;
            bridge.current?.dispose();
            bridge.current = undefined;
        };
    }, []);

    const runDiagnostics = async (): Promise<void> =>
    {
        const connected = bridge.current;
        if (connected === undefined)
        {
            return;
        }

        setBusy(true);
        setError(undefined);
        setLog([]);
        try
        {
            const result = await connected.start("diagnostics.probe", { steps: 5 }, (event: EventMessage) =>
            {
                setLog((previous: Array<string>) => [ ...previous, formatEvent(event) ]);
                if (event.type === "progress")
                {
                    setProgress(event.progress);
                }
            });
            setLog((previous: Array<string>) => [ ...previous, `Result: ${ JSON.stringify(result) }` ]);
        }
        catch (reason: unknown)
        {
            setError(describeError(reason));
        }
        finally
        {
            setBusy(false);
        }
    };

    return (
        <Container
            className="launcher"
            variant="dark"
        >
            <header>
                <Title1 as="h1">Bedform Launcher</Title1>
            </header>
            <Card aria-labelledby="core-heading">
                <Subtitle1
                    as="h2"
                    id="core-heading"
                >
                    Native core
                </Subtitle1>
                { core === undefined
                    ? <Body1 as="p">Connecting…</Body1>
                    : (
                        <dl>
                            <dt><Caption1Strong>Version</Caption1Strong></dt>
                            <dd><Body1>{ core.coreVersion }</Body1></dd>
                            <dt><Caption1Strong>Compiler</Caption1Strong></dt>
                            <dd><Body1>{ core.compiler }</Body1></dd>
                            <dt><Caption1Strong>State</Caption1Strong></dt>
                            <dd><Text font="monospace">{ core.stateDirectory }</Text></dd>
                            <dt><Caption1Strong>Schema</Caption1Strong></dt>
                            <dd><Body1>{ String(core.stateSchemaVersion) }</Body1></dd>
                        </dl>
                    ) }
            </Card>
            <Card aria-labelledby="diagnostics-heading">
                <Subtitle1
                    as="h2"
                    id="diagnostics-heading"
                >
                    Diagnostics
                </Subtitle1>
                <Button
                    color="primary"
                    disabled={ core === undefined }
                    loading={ busy }
                    onClick={ (): void =>
                    {
                        void runDiagnostics();
                    } }
                    type="button"
                >
                    Run diagnostics
                </Button>
                <ProgressBar
                    aria-label="Diagnostic progress"
                    max={ progress?.total ?? 1 }
                    value={ progress?.completed ?? 0 }
                />
                <ol aria-live="polite">
                    { log.map((line: string, index: number) => (
                        <li key={ index }>
                            <Text
                                font="monospace"
                                size={ 200 }
                            >
                                { line }
                            </Text>
                        </li>
                    )) }
                </ol>
            </Card>
            { error === undefined
                ? null
                : (
                    <Body1
                        as="p"
                        className="launcher-error"
                        role="alert"
                    >
                        { error }
                    </Body1>
                ) }
        </Container>
    );
}
