"use client";

/**
 * The landing page's audience guides and their eight-second tab rotation.
 *
 * @file AudienceTabs.tsx
 */

import { TabButton, Toggles } from "@bedform/ui/toggles";
import { useEffect, useRef, useState } from "react";
import { Card } from "@bedform/ui/card";
import { ProgressBar } from "@bedform/ui/progress-bar";
import { Repository } from "./Repository";

const RotationMilliseconds = 8_000;
const PlayerDocs = "https://docs.bedform.dev/docs/players";
const FrameworkDocs = `${Repository}/blob/Master/Package/Bedform/Documentation`;

const Audiences = [
    {
        Features: [
            {
                Description: "Grab a lever, turn a wheel, or slide a control by looking around in the world.",
                Title: "Get hands-on"
            },
            {
                Description: "Aim and press buttons on in-world panels to run machines or make choices.",
                Title: "Stay in the world"
            },
            {
                Description: "Open the add-on’s .mcaddon in Minecraft or join a server running it.",
                Title: "Play in Bedrock"
            }
        ],
        Heading: "A world you can reach into.",
        Id: "players",
        Intro: "Add-ons built with Bedform bring working controls and interactive screens into your world.",
        Label: "For Players",
        Link: `${PlayerDocs}/install/`,
        LinkLabel: "Install an add-on"
    },
    {
        Features: [
            {
                Description: "Run npx bedform build to check types, bundle scripts, and package the add-on.",
                Title: "Ship one .mcaddon"
            },
            {
                Description: "Compose widgets with React and JSX, or wire up interactive levers and sliders.",
                Title: "Build in-world interfaces"
            },
            {
                Description: "Compile cuboid models into rigid bodies with collision shapes for ray queries.",
                Title: "Give models physics"
            }
        ],
        Heading: "From source to world.",
        Id: "developers",
        Intro: "Build Bedrock add-ons in TypeScript with one toolchain for scripts, packs, and assets.",
        Label: "For Developers",
        Link: `${FrameworkDocs}/configuration.md#script-add-on-builds`,
        LinkLabel: "Configure your first build"
    },
    {
        Features: [
            {
                Description: "Deploy bundled behavior and resource packs, including shared Bedform packs.",
                Title: "Deploy the complete build"
            },
            {
                Description: "Players can download the world’s resource packs when they connect.",
                Title: "Get players straight in"
            },
            {
                Description: "Check the game version and required experiments on a copy of your world.",
                Title: "Test before you roll out"
            }
        ],
        Heading: "More for your server to play with.",
        Id: "server-admins",
        Intro: "Bring Bedform add-ons to a shared world through Bedrock’s built-in pack system.",
        Label: "For Server Admins",
        Link: `${PlayerDocs}/install/#join-a-server`,
        LinkLabel: "See how players join"
    }
] as const;

type Audience = typeof Audiences[number];
type Feature = Audience["Features"][number];

/** Shows Bedform capabilities for each audience, with automatic rotation until manual selection. */
export function AudienceTabs()
{
    const [ selected, setSelected ] = useState(0);
    const [ rotating, setRotating ] = useState(true);
    const section = useRef<HTMLElement>(null);
    const tabs = useRef<HTMLDivElement>(null);
    const progress = useRef<HTMLProgressElement>(null);

    /** Locks rotation for the current page visit and opens the visitor's selection. */
    function SelectAudience(index: number): void
    {
        setRotating(false);
        setSelected(index);
    }

    useEffect(() =>
    {
        const tabList = tabs.current;
        /** Reads the selection from the tab button's native change event. */
        function HandleChange(event: Event): void
        {
            const tab = event.target as HTMLButtonElement;
            const index = Audiences.findIndex((audience: Audience) => audience.Id === tab.value);
            if (index >= 0)
            {
                SelectAudience(index);
            }
        }

        tabList?.addEventListener("change", HandleChange);
        return () => tabList?.removeEventListener("change", HandleChange);
    }, []);

    useEffect(() =>
    {
        if (!rotating || !progress.current)
        {
            return;
        }

        const bar = progress.current;
        let lastFrame = performance.now();
        let remaining = RotationMilliseconds;
        bar.value = remaining;

        const tick = (now: number): void =>
        {
            // Keep the current panel available while a visitor is using its keyboard controls or links.
            if (!section.current?.contains(document.activeElement))
            {
                remaining -= Math.max(0, now - lastFrame);
            }

            lastFrame = now;
            bar.value = Math.max(0, remaining);
            if (remaining <= 0)
            {
                setSelected((index: number) => (index + 1) % Audiences.length);
                return;
            }

            frame = requestAnimationFrame(tick);
        };

        let frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [ rotating, selected ]);

    return (
        <section
            aria-label="Who Bedform is for"
            className="landing-shell landing-audience"
            id="toolkit"
            ref={ section }
        >
            <div
                className="landing-audience-frame"
                data-audience={ Audiences[selected].Id }
            >
                { /* Ore UI adds its initialization marker to the tab list and buttons before hydration. */ }
                <Toggles
                    aria-label="Who Bedform is for"
                    className="landing-audience-tabs"
                    ref={ tabs }
                    suppressHydrationWarning
                >
                    { Audiences.map((audience: Audience, index: number) => (
                        <TabButton
                            aria-controls={ `audience-panel-${audience.Id}` }
                            id={ `audience-tab-${audience.Id}` }
                            key={ audience.Id }
                            onClick={ () => SelectAudience(index) }
                            palette="toggle"
                            selected={ selected === index }
                            suppressHydrationWarning
                            tabIndex={ selected === index ? 0 : -1 }
                            type="button"
                            value={ audience.Id }
                        >
                            { audience.Label }
                        </TabButton>
                    )) }
                </Toggles>
                <div className="landing-audience-timer">
                    { rotating && (
                        <ProgressBar
                            aria-label="Time remaining before the next audience tab"
                            max={ RotationMilliseconds }
                            ref={ progress }
                            value={ RotationMilliseconds }
                        />
                    ) }
                </div>
                { Audiences.map((audience: Audience, index: number) => (
                    <div
                        aria-labelledby={ `audience-tab-${audience.Id}` }
                        className="landing-audience-panel"
                        hidden={ selected !== index }
                        id={ `audience-panel-${audience.Id}` }
                        key={ audience.Id }
                        role="tabpanel"
                        tabIndex={ 0 }
                    >
                        <div className="landing-audience-intro">
                            <h2>{ audience.Heading }</h2>
                            <p>{ audience.Intro }</p>
                            <a
                                className="ore-button landing-audience-link"
                                data-color="secondary"
                                href={ audience.Link }
                            >
                                { audience.LinkLabel }
                            </a>
                        </div>
                        <div className="landing-audience-features">
                            { audience.Features.map((feature: Feature) => (
                                <Card
                                    className="landing-audience-feature"
                                    key={ feature.Title }
                                >
                                    <div className="ore-card-body">
                                        <h3>{ feature.Title }</h3>
                                        <p>{ feature.Description }</p>
                                    </div>
                                </Card>
                            )) }
                        </div>
                    </div>
                )) }
            </div>
        </section>
    );
}
