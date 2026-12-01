/**
 * Typed history and retained React pages for world-space widget sessions.
 *
 * @module bedform/Spatial/Navigation
 *
 * @file      Navigation.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as PageMotion from "./Internal/PageMotion.js";
import { InternalProp, Kind } from "./Internal/ComponentKind.js";
import type { ReactElement, ReactNode, RefObject } from "./React/index.js";
import { Core } from "./Internal/React/Core.js";
import { View } from "./Components.js";
import type { ViewProps } from "./Components.js";

/**
 * The string names declared by a stack's route map.
 *
 * @category UtilityType
 * @since 1.0.0
 */
type Name<Routes extends object> = Extract<keyof Routes, string>;

/**
 * A route name and its corresponding params. Parameterless routes may omit Params.
 *
 * @category Model
 * @since 1.0.0
 */
export type Destination<Routes extends object> = {
    [Route in Name<Routes>]-?: Routes[Route] extends undefined
        ? Readonly<{ Name: Route;
            Params?: undefined }>
        : Readonly<{ Name: Route;
            Params: Routes[Route] }>
}[Name<Routes>];

/**
 * A route descriptor read in the context of a mounted history entry.
 *
 * @category Model
 * @since 1.0.0
 */
export type Route<Routes extends object> = {
    [Route in Name<Routes>]-?: Readonly<{ Name: Route;
        Params: Routes[Route] }>
}[Name<Routes>];

/**
 * Correlates a navigation call's route name with the remaining arguments.
 *
 * @category UtilityType
 * @since 1.0.0
 */
type Target<Routes extends object> = {
    [Route in Name<Routes>]-?: Routes[Route] extends undefined
        ? [name: Route, params?: undefined]
        : [name: Route, params: Routes[Route]]
}[Name<Routes>];

/**
 * Operations on the nearest session's current history entry. Requests during a pending
 * navigation or its animation are ignored until it settles.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Controls<Routes extends object>
{
    /** Whether the current entry has an earlier entry. */
    readonly canGoBack: boolean;
    /** Restores the preceding entry when one exists. */
    readonly goBack: () => void;
    /** Updates the current route's params or opens another page. */
    readonly navigate: (...target: Target<Routes>) => void;
    /** Adds a fresh page even if it has the current route's name. */
    readonly push: (...target: Target<Routes>) => void;
    /** Substitutes a fresh page for the current entry. */
    readonly replace: (...target: Target<Routes>) => void;
}

/**
 * A direct page declaration with ordinary spatial children.
 *
 * @category Model
 * @since 1.0.0
 */
export interface PageProps<Routes extends object> extends Pick<ViewProps, "children">
{
    readonly Name: Name<Routes>;
}

/**
 * Page motion overrides. Duration is a positive whole number of renderer ticks, defaulting
 * to five. Offset is a signed horizontal displacement in layout pixels, defaulting to 12.
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface TransitionOptions
{
    readonly Duration?: number;
    readonly Offset?: number;
}

/**
 * Placement and direct page declarations for a session. Keep one Outlet mounted in Shell
 * across page changes. InitialRoute is read when the session mounts.
 *
 * @category Model
 * @since 1.0.0
 */
export interface SessionProps<Routes extends object> extends ViewProps
{
    readonly InitialRoute: Destination<Routes>;
    readonly Shell?: ReactElement;
    readonly Transition?: false | TransitionOptions;
}

/**
 * Components and hooks bound to one route map. Create a stack outside React renders.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Stack<Routes extends object>
{
    readonly Page: (props: PageProps<Routes>) => ReactElement;
    readonly Session: (props: SessionProps<Routes>) => ReactElement;
    readonly useNavigation: () => Controls<Routes>;
    readonly useRoute: () => Route<Routes>;
}

/**
 * One page instance, with a key that remains stable while its params change.
 *
 * @category Model
 * @since 1.0.0
 */
interface Entry<Routes extends object>
{
    readonly Key: number;
    readonly Route: Route<Routes>;
}

/**
 * Session history and its next unused key.
 *
 * @category Model
 * @since 1.0.0
 */
interface History<Routes extends object>
{
    readonly Entries: ReadonlyArray<Entry<Routes>>;
    readonly NextKey: number;
    readonly Exit?: Exit<Routes>;
}

/**
 * Holds the outgoing entry until the renderer has presented the last tick of its exit.
 *
 * @category Model
 * @since 1.0.0
 */
interface Exit<Routes extends object>
{
    readonly Entry: Entry<Routes>;
    readonly Timing: PageMotion.Settings;
}

/**
 * The current session's page elements and outlet registration.
 *
 * @category Model
 * @since 1.0.0
 */
interface OutletContent
{
    readonly Direct: boolean;
    readonly Occupied: RefObject<boolean>;
    readonly Pages: ReadonlyArray<ReactElement>;
}

const Content = Core.createContext<OutletContent | undefined>(undefined);

/**
 * Places the current session's pages inside its persistent shell.
 *
 * @throws { Error } When used outside a session or alongside another outlet for that session.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Outlet(): ReactElement
{
    const content = Core.useContext(Content);
    if (!content)
    {
        throw new Error("Navigation.Outlet must be rendered inside a Navigation Session's Shell.");
    }

    const { Occupied: occupied } = content;
    Core.useLayoutEffect((): (() => void) =>
    {
        if (occupied.current)
        {
            throw new Error("A Navigation Session's Shell must contain exactly one Navigation.Outlet.");
        }

        occupied.current = true;
        return (): void =>
        {
            occupied.current = false;
        };
    }, [ occupied ]);
    return Core.createElement(Kind.NavigationOutlet, content.Direct ? { Align: "stretch",
        Grow: 1 } : null,
    content.Pages);
}

/**
 * Creates typed navigation components and hooks. Each mounted Session owns its own history,
 * while the renderer root determines which viewers share its presentation.
 *
 * @category Factory
 * @since 1.0.0
 */
export function CreateStack<Routes extends object>(): Stack<Routes>
{
    const NavigationContext = Core.createContext<Controls<Routes> | undefined>(undefined);
    const RouteContext = Core.createContext<Route<Routes> | undefined>(undefined);

    /**
     * Declares a named page for its stack's Session.
     *
     * @throws { Error } When rendered outside a direct declaration.
     *
     * @category Constructor
     * @since 1.0.0
     */
    function Page(): never
    {
        throw new Error("Navigation Page must be declared as a direct child of its stack's Session.");
    }

    /**
     * Mounts the widget View, persistent shell and keyed history.
     *
     * @throws { Error } When page declarations, names or shell are invalid.
     *
     * @category Constructor
     * @since 1.0.0
     */
    function Session({
        InitialRoute,
        Shell,
        Transition,
        children,
        ...placement
    }: SessionProps<Routes>): ReactElement
    {
        const timing = Transition === false ? undefined
            : { Duration: Transition?.Duration ?? 5,
                Offset: Transition?.Offset ?? 12 };
        if (timing && (!Number.isSafeInteger(timing.Duration) || timing.Duration < 1 ||
            !Number.isFinite(timing.Offset)))
        {
            throw new RangeError(
                "Navigation Transition requires a positive whole Duration and a finite Offset."
            );
        }

        const pages = new Map<Name<Routes>, PageProps<Routes>>();
        Core.Children.forEach(children, (child: ReactNode): void =>
        {
            if (child == null)
            {
                return;
            }

            if (!Core.isValidElement<PageProps<Routes>>(child) || child.type !== Page)
            {
                throw new Error("Navigation Session children must be direct Pages from the same stack.");
            }

            const { Name: name } = child.props;
            if (typeof name !== "string" || name.length === 0)
            {
                throw new Error("Navigation Page requires a nonempty Name.");
            }

            if (pages.has(name))
            {
                throw new Error(
                    `Duplicate navigation page "${name}". Declare each Page Name once per Session.`
                );
            }

            pages.set(name, child.props);
        });

        const [ history, setHistory ] = Core.useState<History<Routes>>(() => ({
            Entries: [ { Key: 0,
                Route: { Name: InitialRoute.Name,
                    Params: InitialRoute.Params } as Route<Routes> } ],
            NextKey: 1
        }));
        const committed = Core.useRef(history);
        const busy = Core.useRef(false);
        const [ , startTransition ] = Core.useTransition();
        const occupied = Core.useRef(false);
        const current = history.Entries.at(-1)!;
        Core.useLayoutEffect((): void =>
        {
            if (committed.current !== history && !history.Exit)
            {
                busy.current = false;
            }

            committed.current = history;
        }, [ history ]);

        const check = (name: Name<Routes>): PageProps<Routes> =>
        {
            const page = pages.get(name);
            if (!page)
            {
                throw new Error(
                    `Unknown navigation page "${name}". Declare a direct Page with that Name in this Session.`
                );
            }

            return page;
        };

        const change = (next: History<Routes>, previous: Entry<Routes>): void =>
        {
            busy.current = true;
            let exit: Exit<Routes> | undefined;
            if (timing && next.Entries.at(-1)!.Key !== previous.Key)
            {
                const clock = PageMotion.Create(timing, (): void =>
                {
                    setHistory(next);
                });
                exit = { Entry: previous,
                    Timing: clock };
            }

            startTransition((): void => setHistory(exit ? { ...next,
                Exit: exit } : next));
        };

        const open = (operation: "navigate" | "push" | "replace", [ name, params ]: Target<Routes>): void =>
        {
            if (busy.current)
            {
                return;
            }

            check(name);
            const previous = committed.current;
            const last = previous.Entries.at(-1)!;
            // Target keeps the name and params correlated at the call site.
            const route = { Name: name,
                Params: params } as Route<Routes>;
            const reuse = operation === "navigate" && last.Route.Name === name;
            const prefix = reuse || operation === "replace"
                ? previous.Entries.slice(0, -1)
                : previous.Entries;
            change({
                Entries: [ ...prefix, { Key: reuse ? last.Key : previous.NextKey,
                    Route: route } ],
                NextKey: reuse ? previous.NextKey : previous.NextKey + 1
            }, last);
        };

        const controls: Controls<Routes> = {
            canGoBack: history.Entries.length > 1,
            goBack: (): void =>
            {
                const previous = committed.current;
                if (!busy.current && previous.Entries.length > 1)
                {
                    change({ ...previous,
                        Entries: previous.Entries.slice(0, -1) }, previous.Entries.at(-1)!);
                }
            },
            navigate: (...target: Target<Routes>): void => open("navigate", target),
            push: (...target: Target<Routes>): void => open("push", target),
            replace: (...target: Target<Routes>): void => open("replace", target)
        };
        const outgoing = history.Exit?.Entry;
        const directLayout = Shell === undefined ? {
            Align: placement.Align,
            Gap: placement.Gap,
            Grow: 1,
            Justify: placement.Justify
        } : {};
        const entries = outgoing && !history.Entries.includes(outgoing)
            ? [ ...history.Entries, outgoing ]
            : history.Entries;
        const retained = entries.map((entry: Entry<Routes>): ReactElement =>
        {
            const phase = entry === outgoing ? "outgoing" : entry === current ? "incoming" : undefined;
            const motion: PageMotion.Page | undefined = history.Exit && phase
                ? Object.freeze({ Phase: phase,
                    Timing: history.Exit.Timing })
                : undefined;
            return Core.createElement(
                Core.Activity,
                {
                    children: Core.createElement(
                        Kind.NavigationPage,
                        { ...directLayout,
                            [InternalProp.PageMotion]: motion,
                            Position: phase === "outgoing" ? "absolute" : undefined },
                        Core.createElement(
                            RouteContext.Provider, { value: entry.Route }, check(entry.Route.Name).children
                        )
                    ),
                    key: entry.Key,
                    mode: phase ? "visible" : "hidden"
                }
            );
        });

        Core.useLayoutEffect((): void =>
        {
            if (!occupied.current)
            {
                throw new Error(
                    "A Navigation Session's Shell must contain exactly one Navigation.Outlet."
                );
            }
        });

        return Core.createElement(NavigationContext.Provider, { value: controls },
            Core.createElement(Content.Provider, { value: { Direct: Shell === undefined,
                Occupied: occupied,
                Pages: retained } },
            Core.createElement(View, placement, Shell ?? Core.createElement(Outlet))));
    }

    /**
     * Reads the navigation operations for the nearest matching Session.
     *
     * @throws { Error } When used outside its stack's Session.
     *
     * @category Accessor
     * @since 1.0.0
     */
    function useNavigation(): Controls<Routes>
    {
        const controls = Core.useContext(NavigationContext);
        if (!controls)
        {
            throw new Error("useNavigation must be called inside its stack's Navigation Session.");
        }

        return controls;
    }

    /**
     * Reads the route belonging to the calling page's history entry.
     *
     * @throws { Error } When used outside its stack's mounted Page.
     *
     * @category Accessor
     * @since 1.0.0
     */
    function useRoute(): Route<Routes>
    {
        const route = Core.useContext(RouteContext);
        if (!route)
        {
            throw new Error("useRoute must be called inside its stack's mounted Navigation Page.");
        }

        return route;
    }

    return { Page,
        Session,
        useNavigation,
        useRoute };
}
