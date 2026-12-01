/**
 * Checks both public navigation entry points and route-parameter correlation.
 *
 * @module bedform/Test/SpatialNavigation.types
 *
 * @file      SpatialNavigation.types.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import { CreateStack, Outlet } from "bedform/Spatial/Navigation";
import { Navigation, React } from "bedform/Spatial";

/**
 * Route parameters used by the consumer.
 *
 * @category Testing
 * @since 1.0.0
 */
interface Detail
{
    readonly Id: number;
}

/**
 * Consumer route map declared as an interface.
 *
 * @category Testing
 * @since 1.0.0
 */
interface Routes
{
    readonly Home: undefined;
    readonly Detail: Detail;
}

const Stack = CreateStack<Routes>();
const Other: typeof Stack = Navigation.CreateStack<Routes>();

/**
 * Checks navigation calls and narrowing at a page call site.
 *
 * @category Testing
 * @since 1.0.0
 */
export function Check(): React.ReactElement
{
    const route: Navigation.Route<Routes> = Stack.useRoute();
    const navigation: Navigation.Controls<Routes> = Stack.useNavigation();
    if (route.Name === "Detail")
    {
        navigation.push("Detail", { Id: route.Params.Id });
    }
    else
    {
        const params: undefined = route.Params;
        navigation.replace("Home", params);
    }

    navigation.navigate("Home");
    // @ts-expect-error Detail requires params.
    navigation.navigate("Detail");
    // @ts-expect-error Home has no params.
    navigation.push("Home", { Id: 1 });
    // @ts-expect-error Detail requires a numeric Id.
    navigation.replace("Detail", { Id: "1" });
    // @ts-expect-error Unknown route name.
    navigation.navigate("Missing");
    // @ts-expect-error Initial route must include matching params.
    const initial: Navigation.Destination<Routes> = { Name: "Detail" };
    // @ts-expect-error Page names must come from the route map.
    React.createElement(Stack.Page, { Name: "Missing" });
    void initial;
    return React.createElement(Other.Session, {
        Dimension: "test:world",
        InitialRoute: { Name: "Detail",
            Params: { Id: 1 } },
        Shell: React.createElement(Outlet)
    }, React.createElement(Other.Page, { Name: "Detail" }));
}
