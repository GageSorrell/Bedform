/**
 * Minecraft-styled graph nodes, connection handles and controlled editing on a spatial View.
 *
 * @module bedform/Spatial/NodeEditor
 *
 * @file      NodeEditor.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import type { Activation, BezierPoints, BoxProps, Child, EdgeProps as CurveProps } from "./ComponentTypes.js";
import { InternalProp, Kind } from "./Internal/ComponentKind.js";
import type { LocalPoint, TextProps } from "./ComponentTypes.js";
import { Panel, Text } from "./Components.js";
import { CheckProps } from "./Internal/ComponentRules.js";
import { Core } from "./Internal/React/Core.js";
import type { ReactElement } from "./React/index.js";

/**
 * The side of a node where a handle is attached.
 *
 * @category Model
 * @since 1.0.0
 */
export type Side = "top" | "right" | "bottom" | "left";

/**
 * A port on a node. Offset runs from 0 to 1 along its side, from left to right or top to bottom.
 * Multiple ports on a side are spaced evenly when Offset is omitted. Connectable defaults to true.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Handle
{
    readonly Id: string;
    readonly Type: "source" | "target";
    readonly Side?: Side;
    readonly Offset?: number;
    readonly Connectable?: boolean;
}

/**
 * A handle reference. Omit Handle to use the first matching source or target port on Node.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Endpoint
{
    readonly Node: string;
    readonly Handle?: string;
}

/**
 * A directed graph connection. Editor callbacks supply resolved handle IDs.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Connection
{
    readonly Source: Endpoint;
    readonly Target: Endpoint;
}

/**
 * Node dimensions in View layout pixels.
 *
 * @category Model
 * @since 1.0.0
 */
export interface Size
{
    readonly Width: number;
    readonly Height: number;
}

/**
 * A node with a clickable title bar, optional spatial widget content and input/output ports.
 * Position is relative to the editor's parent content box. Width and Height default to 96 and 48.
 * With no explicit Handles, the node has an input on the left and an output on the right.
 * OnMove and OnResize receive proposed geometry while the player holds a registered gesture item.
 *
 * @category Model
 * @since 1.0.0
 */
export interface NodeProps extends Pick<BoxProps, "Access" | "Layer" | "Pointer" | "RequiredItem" | "Visible">
{
    readonly Id: string;
    readonly Title: string;
    readonly Position: LocalPoint;
    readonly Width?: number;
    readonly Height?: number;
    readonly Handles?: ReadonlyArray<Handle>;
    readonly Selected?: boolean;
    readonly Disabled?: boolean;
    readonly Connectable?: boolean;
    readonly OnSelect?: (event: Activation) => void;
    readonly OnMove?: (point: LocalPoint, event: Activation) => void;
    readonly OnResize?: (size: Size, event: Activation) => void;
    readonly children?: Child;
}

/**
 * An edge attached to two nodes in an Editor. Bezier routing uses the direction of each port.
 * Straight routing connects the ports directly. Step routing uses orthogonal segments.
 *
 * @category Model
 * @since 1.0.0
 */
export interface GraphEdgeProps extends Connection,
    Pick<CurveProps, "Access" | "Arrow" | "ArrowSize" | "Color" | "Disabled" |
        "Editing" | "Layer" | "Pointer" | "RequiredItem" | "Thickness" | "Visible">
{
    readonly Id: string;
    readonly Route?: "bezier" | "straight" | "step";
    readonly Selected?: boolean;
}

/**
 * Edge accepts either named graph endpoints or the original explicit Bézier control points.
 *
 * @category Model
 * @since 1.0.0
 */
export type EdgeProps = GraphEdgeProps | CurveProps;

/**
 * A controlled graph. Strict mode pairs source and target ports. Loose mode also permits matching
 * port types and uses click order when both ports have the same type. A connection or reconnection
 * changes the graph when the consumer updates Edges. IsValidConnection runs after built-in checks.
 *
 * @category Model
 * @since 1.0.0
 */
export interface EditorProps
{
    readonly Nodes: ReadonlyArray<NodeProps>;
    readonly Edges?: ReadonlyArray<GraphEdgeProps>;
    readonly ConnectionMode?: "strict" | "loose";
    readonly IsValidConnection?: (connection: Connection, edgeId?: string) => boolean;
    readonly OnConnect?: (connection: Connection, event: Activation) => void;
    readonly OnReconnect?: (id: string, connection: Connection, event: Activation) => void;
    readonly OnEdgeSelect?: (id: string, event: Activation) => void;
}

/**
 * Resolved port geometry relative to the editor's parent content box.
 *
 * @category Model
 * @since 1.0.0
 */
interface Port
{
    readonly Handle: Handle;
    readonly Side: Side;
    readonly Point: LocalPoint;
    readonly Endpoint: Required<Endpoint>;
    readonly Enabled: boolean;
}

/**
 * The first Use in a connection, or the edge endpoint that the player has chosen to replace.
 *
 * @category Model
 * @since 1.0.0
 */
type Pending = Endpoint | { readonly Edge: string;
    readonly End: "Source" | "Target" };

/**
 * Editor data shared by the node and edge widgets.
 *
 * @category Model
 * @since 1.0.0
 */
interface Graph
{
    readonly Ports: ReadonlyMap<string, ReadonlyArray<Port>>;
    readonly Pending: ReadonlyMap<string, Pending>;
    readonly UsePort?: (port: Port, event: Activation) => void;
    readonly Reconnect?: (id: string, end: "Source" | "Target", event: Activation) => void;
    readonly SelectEdge?: EditorProps["OnEdgeSelect"];
}

const GraphContext = Core.createContext<Graph | undefined>(undefined);
const MinWidth = 40;
const MinHeight = 30;
const PortSize = 8;
const DefaultHandles: ReadonlyArray<Handle> = [
    { Id: "in",
        Type: "target" },
    { Id: "out",
        Type: "source" }
];
const Outward: Readonly<Record<Side, LocalPoint>> = {
    bottom: { X: 0,
        Y: 1 },
    left: { X: -1,
        Y: 0 },
    right: { X: 1,
        Y: 0 },
    top: { X: 0,
        Y: -1 }
};

/**
 * Resolves the same dimensions for the widget and its edges.
 *
 * @category Getter
 * @since 1.0.0
 */
function Dimensions(node: NodeProps): Size
{
    return { Height: Math.max(MinHeight, node.Height ?? 48),
        Width: Math.max(MinWidth, node.Width ?? 96) };
}

/**
 * Resolves port identities, direction and coordinates. Hidden nodes have no ports.
 *
 * @throws { TypeError } When node geometry or a handle descriptor is invalid.
 *
 * @category Transforming
 * @since 1.0.0
 */
function PortsOf(node: NodeProps): ReadonlyArray<Port>
{
    const { Width, Height } = Dimensions(node);
    const { X, Y } = node.Position;
    if (!node.Id || ![ X, Y, Width, Height ].every(Number.isFinite))
    {
        throw new TypeError("Each graph node needs an ID and finite geometry.");
    }

    const groups = new Map<Side, Array<Handle>>();
    const ids = new Set<string>();
    for (const handle of node.Handles ?? DefaultHandles)
    {
        const side = handle.Side ?? (handle.Type === "target" ? "left" : "right");
        if (!handle.Id || ids.has(handle.Id) || !Object.hasOwn(Outward, side) ||
            (handle.Type !== "source" && handle.Type !== "target") ||
            (handle.Offset !== undefined && !(handle.Offset >= 0 && handle.Offset <= 1)))
        {
            throw new TypeError(`Invalid or duplicate handle on graph node ${node.Id}.`);
        }

        ids.add(handle.Id);
        const group = groups.get(side) ?? [];
        group.push(handle);
        groups.set(side, group);
    }

    if (node.Visible === false)
    {
        return [];
    }

    return Array.from(groups, ([ side, group ]: [Side, Array<Handle>]) =>
        group.map((handle: Handle, index: number): Port =>
        {
            const offset = handle.Offset ?? (index + 1) / (group.length + 1);
            const horizontal = side === "top" || side === "bottom";
            return {
                Enabled: !node.Disabled && node.Connectable !== false && handle.Connectable !== false,
                Endpoint: { Handle: handle.Id,
                    Node: node.Id },
                Handle: handle,
                Point: {
                    X: X + (horizontal ? Width * offset : side === "right" ? Width : 0),
                    Y: Y + (horizontal ? side === "bottom" ? Height : 0 : Height * offset)
                },
                Side: side
            };
        })).flat();
}

/**
 * Resolves a named endpoint, or the first port matching the requested direction.
 *
 * @category Getter
 * @since 1.0.0
 */
function FindPort(ports: Graph["Ports"], endpoint: Endpoint, type: Handle["Type"]): Port | undefined
{
    return ports.get(endpoint.Node)?.find((port: Port) =>
        endpoint.Handle === undefined ? port.Handle.Type === type : port.Handle.Id === endpoint.Handle);
}

/**
 * Compares stable port identities.
 *
 * @category Predicate
 * @since 1.0.0
 */
function SameEndpoint(a: Endpoint, b: Endpoint): boolean
{
    return a.Node === b.Node && a.Handle === b.Handle;
}

/**
 * Builds the handlers for a title or corner drag. The starting ray and geometry stay fixed for
 * the whole gesture while controlled prop changes are committed.
 *
 * @category Factory
 * @since 1.0.0
 */
function DragHandlers(
    origins: Map<string, DragOrigin>,
    node: NodeProps,
    resize: boolean
): BoxProps
{
    const change = resize ? node.OnResize : node.OnMove;
    if (node.Disabled || !change)
    {
        return {};
    }

    return {
        OnCancel: (event: Activation): void => { origins.delete(event.ViewerId); },
        OnUseMove: (event: Activation): void =>
        {
            const origin = origins.get(event.ViewerId);
            if (!origin || !event.Point)
            {
                return;
            }

            const dx = event.Point.X - origin.Point.X;
            const dy = event.Point.Y - origin.Point.Y;
            if (resize)
            {
                node.OnResize?.({
                    Height: Math.max(MinHeight, origin.Size.Height + dy),
                    Width: Math.max(MinWidth, origin.Size.Width + dx)
                }, event);
            }
            else
            {
                node.OnMove?.({ X: origin.Position.X + dx,
                    Y: origin.Position.Y + dy }, event);
            }
        },
        OnUseRelease: (event: Activation): void => { origins.delete(event.ViewerId); },
        OnUseStart: (event: Activation): void =>
        {
            if (event.Point)
            {
                origins.set(event.ViewerId, {
                    Point: event.Point,
                    Position: node.Position,
                    Size: Dimensions(node)
                });
            }
        }
    };
}

/**
 * An individual player's gesture origin.
 *
 * @category Model
 * @since 1.0.0
 */
interface DragOrigin
{
    readonly Point: LocalPoint;
    readonly Position: LocalPoint;
    readonly Size: Size;
}

/**
 * Creates a beveled Minecraft node with a title, spatial content and optional interactive ports.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Node(props: NodeProps): ReactElement
{
    const graph = Core.useContext(GraphContext);
    const moving = Core.useRef(new Map<string, DragOrigin>()).current;
    const resizing = Core.useRef(new Map<string, DragOrigin>()).current;
    const { Width, Height } = Dimensions(props);
    const { X, Y } = props.Position;
    const ports = graph?.Ports.get(props.Id) ?? PortsOf(props);
    const pending = Array.from(graph?.Pending.values() ?? []);
    const title = Core.createElement(Panel, {
        ...DragHandlers(moving, props, false),
        Align: "stretch",
        BackgroundColor: props.Disabled ? "#888888" : props.Selected ? "#3C8527" : "#ACACAC",
        Height: 17,
        Justify: "center",
        OnActivate: props.Disabled ? undefined : props.OnSelect,
        Padding: { Left: 4,
            Right: 4 },
        Position: "absolute",
        Width: Width - 4,
        X: 2,
        Y: 2
    }, Core.createElement(Text, {
        Color: props.Selected && !props.Disabled ? "#FFFFFF" : "#272727",
        [InternalProp.MaxLines]: 1
    } as TextProps, props.Title));

    const body = Core.createElement(Panel, {
        Align: "stretch",
        BackgroundColor: "#C6C6C6",
        Height: Height - 22,
        Padding: 4,
        Position: "absolute",
        Width: Width - 4,
        X: 2,
        Y: 19
    }, props.children as never);

    return Core.createElement(Panel, {
        Access: props.Access,
        BackgroundColor: "#272727",
        Height,
        Layer: props.Layer ?? (props.Selected ? 1 : 0),
        Pointer: props.Pointer,
        Position: "absolute",
        RequiredItem: props.RequiredItem,
        Visible: props.Visible,
        Width,
        X,
        Y
    }, Core.createElement(Panel, {
        BackgroundColor: props.Selected ? "#87D363" : "#F5F5F5",
        Height: Height - 2,
        Position: "absolute",
        Width: Width - 2,
        X: 1,
        Y: 1
    }), title, body, ...ports.map((port: Port) =>
    {
        const armed = pending.some((entry: Pending) => "Node" in entry && SameEndpoint(entry, port.Endpoint));
        const usePort = graph?.UsePort;
        return Core.createElement(Panel, {
            BackgroundColor: !port.Enabled ? "#777777" : armed ? "#F8D66D"
                : port.Handle.Type === "source" ? "#3C8527" : "#424D68",
            Height: PortSize,
            OnActivate: port.Enabled && usePort
                ? (event: Activation): void => usePort(port, event)
                : undefined,
            Position: "absolute",
            Width: PortSize,
            X: port.Point.X - X - PortSize / 2,
            Y: port.Point.Y - Y - PortSize / 2,
            key: port.Handle.Id
        });
    }), props.OnResize && !props.Disabled ? Core.createElement(Panel, {
        ...DragHandlers(resizing, props, true),
        BackgroundColor: "#696969",
        Height: 6,
        Position: "absolute",
        Width: 6,
        X: Width - 9,
        Y: Height - 9
    }) : null);
}

/**
 * Places the existing endpoint-editable curve descriptor in the spatial host tree.
 *
 * @throws { Error } When the curve's descriptor or child contract is invalid.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Curve(props: CurveProps): ReactElement
{
    const [ failure, setFailure ] = Core.useState<Error | undefined>(undefined);
    const fail = Core.useCallback((error: Error): void => setFailure(error), []);
    if (failure)
    {
        throw failure;
    }

    const host = { ...props,
        [InternalProp.Failure]: fail };
    CheckProps(Kind.Edge, host);
    if (Core.Children.count((host as { children?: Child }).children as never) !== 0)
    {
        throw new Error("Edge accepts no children.");
    }

    return Core.createElement(Kind.Edge, host);
}

/**
 * Routes a connection using each port's outward direction. Step links use a two-bend route
 * between parallel sides and a shared elbow between perpendicular sides.
 *
 * @category Geometry
 * @since 1.0.0
 */
function Route(source: Port, target: Port, route: GraphEdgeProps["Route"]): ReadonlyArray<BezierPoints>
{
    const a = source.Point;
    const b = target.Point;
    const u = Outward[source.Side];
    const v = Outward[target.Side];
    if (route === "straight")
    {
        return [ [ a, b ] ];
    }

    const distance = Math.hypot(a.X - b.X, a.Y - b.Y);
    const reach = route === "step" ? Math.min(12, distance / 4) : Math.max(16, distance / 2);
    const c = { X: a.X + u.X * reach,
        Y: a.Y + u.Y * reach };
    const d = { X: b.X + v.X * reach,
        Y: b.Y + v.Y * reach };
    if (route !== "step")
    {
        return [ [ a, c, d, b ] ];
    }

    let bends: ReadonlyArray<LocalPoint>;
    if (u.X !== 0 && v.X !== 0)
    {
        const x = (c.X + d.X) / 2;
        bends = [ { X: x,
            Y: c.Y }, { X: x,
            Y: d.Y } ];
    }
    else if (u.Y !== 0 && v.Y !== 0)
    {
        const y = (c.Y + d.Y) / 2;
        bends = [ { X: c.X,
            Y: y }, { X: d.X,
            Y: y } ];
    }
    else
    {
        bends = [ u.X !== 0 ? { X: d.X,
            Y: c.Y } : { X: c.X,
            Y: d.Y } ];
    }

    const path = [ a, c, ...bends, d, b ];
    // Remove zero-length segments so the arrow always belongs to the final visible segment.
    return path.slice(1).flatMap((point: LocalPoint, index: number): Array<BezierPoints> =>
    {
        const start = path[index]!;
        return start.X === point.X && start.Y === point.Y ? [] : [ [ start, point ] ];
    });
}

/**
 * Places a stroke using nonnegative control coordinates relative to its own bounds.
 *
 * @category Constructor
 * @since 1.0.0
 */
function Stroke(points: BezierPoints, props: GraphEdgeProps, index: number, arrow: boolean): ReactElement
{
    const { Access, ArrowSize, Color, Editing, Layer, Pointer, RequiredItem, Selected, Thickness } = props;
    const inset = Math.max((Thickness ?? 2) / 2, arrow ? (ArrowSize ?? (Thickness ?? 2) * 4) * 1.1 : 0);
    const x = Math.min(...points.map((point: LocalPoint) => point.X)) - inset;
    const y = Math.min(...points.map((point: LocalPoint) => point.Y)) - inset;
    return Core.createElement(Curve, {
        Access,
        Arrow: arrow,
        ArrowSize,
        Color: Color ?? (Selected ? "#A2E46F" : "#7BBDC7"),
        Disabled: true,
        Editing,
        Height: Math.max(...points.map((point: LocalPoint) => point.Y)) - y + inset,
        Layer: Layer ?? -1,
        Pointer,
        Points: points.map((point: LocalPoint) => ({ X: point.X - x,
            Y: point.Y - y })) as unknown as BezierPoints,
        Position: "absolute",
        RequiredItem,
        Thickness,
        Width: Math.max(...points.map((point: LocalPoint) => point.X)) - x + inset,
        X: x,
        Y: y,
        key: index
    });
}

/**
 * Creates a visible Use target along a connection to select it or replace an endpoint.
 *
 * @category Constructor
 * @since 1.0.0
 */
function EdgeControl(
    edge: GraphEdgeProps, point: LocalPoint, label: string, active: boolean,
    activate: (event: Activation) => void
): ReactElement
{
    return Core.createElement(Panel, {
        Access: edge.Access,
        BackgroundColor: active ? "#F8D66D" : label === "Source" ? "#3C8527" : "#424D68",
        Height: 9,
        Layer: edge.Layer ?? -1,
        OnActivate: activate,
        Pointer: edge.Pointer,
        Position: "absolute",
        RequiredItem: edge.RequiredItem,
        Width: 9,
        X: point.X - 4.5,
        Y: point.Y - 4.5,
        key: label
    });
}

/**
 * Samples the route at a fraction of its rendered segments, using the same Bézier interpolation
 * as the stroke.
 *
 * @category Geometry
 * @since 1.0.0
 */
function Along(paths: ReadonlyArray<BezierPoints>, fraction: number): LocalPoint
{
    const along = paths.length * fraction;
    let points: ReadonlyArray<LocalPoint> = paths[Math.floor(along)]!;
    const t = along % 1;
    while (points.length > 1)
    {
        points = points.slice(1).map((end: LocalPoint, index: number): LocalPoint =>
        {
            const start = points[index]!;
            return { X: start.X + (end.X - start.X) * t,
                Y: start.Y + (end.Y - start.Y) * t };
        });
    }

    return points[0]!;
}

/**
 * Creates a graph connection or the original standalone point-based edge widget.
 *
 * @throws { Error } When a named connection is used outside an Editor.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Edge(props: EdgeProps): ReactElement | null
{
    const graph = Core.useContext(GraphContext);
    if ("Points" in props)
    {
        return Core.createElement(Curve, props);
    }

    if (!graph)
    {
        throw new Error("An edge with named endpoints needs a spatial NodeEditor.Editor.");
    }

    const source = FindPort(graph.Ports, props.Source, "source");
    const target = FindPort(graph.Ports, props.Target, "target");
    if (!source || !target || props.Visible === false)
    {
        return null;
    }

    const paths = Route(source, target, props.Route);
    const widgets = paths.map((points: BezierPoints, index: number): ReactElement =>
        Stroke(points, props, index, props.Arrow !== false && index === paths.length - 1));
    const reconnect = graph.Reconnect;
    const select = graph.SelectEdge;
    if (!props.Disabled && paths.length > 0)
    {
        if (select)
        {
            widgets.push(EdgeControl(props, Along(paths, 0.5), "select", props.Selected === true,
                (event: Activation): void => select(props.Id, event)));
        }

        if (reconnect)
        {
            for (const end of [ "Source", "Target" ] as const)
            {
                const active = Array.from(graph.Pending.values()).some((entry: Pending) =>
                    "Edge" in entry && entry.Edge === props.Id && entry.End === end);
                widgets.push(EdgeControl(props, Along(paths, end === "Source" ? 0.25 : 0.75), end, active,
                    (event: Activation): void => reconnect(props.Id, end, event)));
            }
        }
    }

    return Core.createElement(Core.Fragment, null, ...widgets);
}

/**
 * Renders a controlled graph inside the current spatial layout. Use a port, then another port to
 * connect. Use the same port again to cancel. With OnReconnect, the two grips on each edge let a
 * player replace either endpoint. Each player starts and completes their own connection.
 *
 * @throws { TypeError } When the graph repeats a node or edge ID.
 *
 * @category Constructor
 * @since 1.0.0
 */
export function Editor(props: EditorProps): ReactElement
{
    const pending = Core.useRef(new Map<string, Pending>()).current;
    const [ , refresh ] = Core.useState(0);
    const ports = new Map<string, ReadonlyArray<Port>>();
    const edges = new Map<string, GraphEdgeProps>();
    for (const node of props.Nodes)
    {
        if (ports.has(node.Id))
        {
            throw new TypeError(`Duplicate graph node ID: ${node.Id}.`);
        }

        ports.set(node.Id, PortsOf(node));
    }

    for (const edge of props.Edges ?? [])
    {
        if (!edge.Id || edges.has(edge.Id))
        {
            throw new TypeError(`Missing or duplicate graph edge ID: ${edge.Id}.`);
        }

        edges.set(edge.Id, edge);
    }

    const update = (viewer: string, next?: Pending): void =>
    {
        if (next)
        {
            pending.set(viewer, next);
        }
        else
        {
            pending.delete(viewer);
        }

        refresh((revision: number): number => revision + 1);
    };

    const usePort = (port: Port, event: Activation): void =>
    {
        const viewer = event.ViewerId;
        const current = pending.get(viewer);
        const replaced = current && "Edge" in current ? edges.get(current.Edge) : undefined;
        const end = current && "Edge" in current ? current.End : undefined;
        const from = current && "Node" in current ? FindPort(ports, current, "source") : undefined;
        if (!end && !from?.Enabled)
        {
            update(viewer, props.OnConnect ? port.Endpoint : undefined);
            return;
        }

        if (end && (!replaced || replaced.Disabled || replaced.Visible === false))
        {
            update(viewer);
            return;
        }

        const swap = from?.Handle.Type === "target" && port.Handle.Type === "source";
        const source = end === "Target" ? FindPort(ports, replaced!.Source, "source")
            : end === "Source" || swap ? port : from;
        const target = end === "Source" ? FindPort(ports, replaced!.Target, "target") : swap ? from : port;
        if (!source?.Enabled || !target?.Enabled)
        {
            update(viewer);
            return;
        }

        if (SameEndpoint(source.Endpoint, target.Endpoint))
        {
            update(viewer);
            return;
        }

        if (props.ConnectionMode !== "loose" &&
            (source.Handle.Type !== "source" || target.Handle.Type !== "target"))
        {
            return;
        }

        const connection: Connection = { Source: source.Endpoint,
            Target: target.Endpoint };
        const duplicate = Array.from(edges.values()).some((edge: GraphEdgeProps) =>
        {
            const a = FindPort(ports, edge.Source, "source");
            const b = FindPort(ports, edge.Target, "target");
            return a && b && SameEndpoint(connection.Source, a.Endpoint) &&
                SameEndpoint(connection.Target, b.Endpoint);
        });
        if (duplicate || props.IsValidConnection?.(connection, replaced?.Id) === false)
        {
            return;
        }

        update(viewer);
        if (replaced)
        {
            props.OnReconnect?.(replaced.Id, connection, event);
        }
        else
        {
            props.OnConnect?.(connection, event);
        }
    };

    const graph: Graph = {
        Pending: new Map(pending),
        Ports: ports,
        Reconnect: props.OnReconnect
            ? (id: string, end: "Source" | "Target", event: Activation): void =>
            {
                const current = pending.get(event.ViewerId);
                const same = current && "Edge" in current && current.Edge === id && current.End === end;
                update(event.ViewerId, same ? undefined : { Edge: id,
                    End: end });
            }
            : undefined,
        SelectEdge: props.OnEdgeSelect,
        UsePort: props.OnConnect || props.OnReconnect ? usePort : undefined
    };
    return Core.createElement(GraphContext.Provider, { value: graph },
        Array.from(edges.values(), (edge: GraphEdgeProps) => Core.createElement(Edge, { ...edge,
            key: edge.Id })),
        props.Nodes.map((node: NodeProps) => Core.createElement(Node, { ...node,
            key: node.Id }))
    );
}
