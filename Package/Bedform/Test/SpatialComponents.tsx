/**
 * Installed JSX component contracts and an executable spatial widget consumer.
 *
 * @module bedform/Test/SpatialComponents
 *
 * @file      SpatialComponents.tsx
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

import * as C from "bedform/Spatial/Components";
import { Inherit, Light, Resolve } from "bedform/Spatial/ThemeMode";
import { useField, useForm, useSubmit } from "bedform/Spatial/Form";
import type { ReactElement } from "bedform/Spatial/React";
import type { ThemeMode } from "bedform/Spatial/ThemeMode";
import { useState } from "bedform/Spatial/React";

/**
 * Composes all public component families without ambient React or native types.
 *
 * @category Testing
 * @since 1.0.0
 */
export function Sample(): ReactElement
{
    const [ recipeOpen, setRecipeOpen ] = useState(false);
    const form = useForm({
        InitialValues: { Name: "" },
        OnSubmit: () => undefined,
        Validate: () => ({ Name: { Message: "Enter a name",
            Status: "error" } })
    });
    const name = useField(form, "Name");
    const submit = useSubmit(form);
    return <C.ThemeProvider theme="dark"
        Tokens={ { FramePadding: 6 } }>
        <C.View Dimension="test:packed"
            Width={ 220 }
            Height={ 180 }>
            <C.ThemeProvider theme={ Resolve(Inherit, Light) }>
                <C.TitledPanel Width={ 200 }
                    Height={ 160 }
                    Title={ <C.Text>Inventory</C.Text> }>
                    <C.Tabs>
                        <C.TabButton Selected={ recipeOpen }
                            OnActivate={ () => setRecipeOpen((open: boolean) => !open) }
                            appearance="recipe"><C.Text>Recipes</C.Text></C.TabButton>
                        <C.TabButton appearance="subtle"><C.Text>?</C.Text></C.TabButton>
                        <C.TabButton OnActivate={ () => setRecipeOpen(false) }
                            appearance="subtle"><C.Text>×</C.Text></C.TabButton>
                    </C.Tabs>
                    <C.InputScope RequiredItem="minecraft:stick">
                        <C.Row Gap={ 2 }>
                            <C.Slot><C.ItemStack Item="minecraft:stone"
                                Quantity={ 2 } /></C.Slot>
                            <C.Image Source={ {
                                FrameCount: 1,
                                FrameTicks: 1,
                                Height: 16,
                                Id: "packed",
                                Kind: "image",
                                Particle: "test:packed",
                                Version: 1,
                                Width: 16 } } />
                            <C.Mob Type="minecraft:pig" />
                        </C.Row>
                        <C.ScrollView Height={ 70 }
                            scrollbarVisibility="hover"><C.Column>
                                <C.Panel><C.Button appearance="raised">
                                    <C.Text>Action <C.Text Color="#FF0000">now</C.Text></C.Text>
                                </C.Button></C.Panel>
                                <C.Toggle Checked><C.Text>Enabled</C.Text></C.Toggle>
                                <C.Slider Value={ 0.5 }><C.Text>Volume</C.Text></C.Slider>
                                <C.Callout Kind="Note"
                                    Heading={ <C.Text>Heading</C.Text> }><C.Text>Body</C.Text></C.Callout>
                                <C.Divider /><C.Bar Value={ 3 }
                                    Maximum={ 10 }><C.Text>Health</C.Text></C.Bar>
                            </C.Column></C.ScrollView>
                    </C.InputScope>
                </C.TitledPanel>
            </C.ThemeProvider>
        </C.View>
        <C.View Dimension={ { id: "test:other" } }>
            <C.FramedPanel>
                <C.Field Label="Player name"
                    Message={ name.Message }
                    Status={ name.Status }>
                    <C.Input OnChange={ name.OnChange }
                        Value={ name.Value } />
                </C.Field>
                <C.Button { ...submit }><C.Text>Save name</C.Text></C.Button>
            </C.FramedPanel>
        </C.View>
    </C.ThemeProvider>;
}

/**
 * Places a framed panel behind a provider and a forbidden visual ancestor.
 *
 * @category Testing
 * @since 1.0.0
 */
export function InvalidFrame(): ReactElement
{
    return <C.View Dimension="test:packed">
        <C.Row>
            <C.ThemeProvider>
                <C.FramedPanel />
            </C.ThemeProvider>
        </C.Row>
    </C.View>;
}

// @ts-expect-error Bare strings are not container children.
const Bare = <C.Panel>bare</C.Panel>;
// @ts-expect-error Omitting theme is how a provider inherits its enclosing theme.
const Inherited = <C.ThemeProvider theme="inherit" />;
// @ts-expect-error The inherited sentinel is not an explicit theme selection.
const ExplicitTheme: ThemeMode.Resolved = Inherit;
// @ts-expect-error An inherited mode cannot serve as the resolved fallback.
const UnresolvedFallback = () => Resolve(Light, Inherit);
void Inherited;
void ExplicitTheme;
void UnresolvedFallback;
// @ts-expect-error Numbers must be Text children.
const NumberChild = <C.View Dimension="test:world">{42}</C.View>;
// @ts-expect-error Conditional arrays cannot admit strings.
const ArrayChild = <C.Row>{[ "bare" ]}</C.Row>;
// @ts-expect-error Slot accepts at most one element.
const Many = <C.Slot><C.ItemStack Item="a" /><C.ItemStack Item="b" /></C.Slot>;
// @ts-expect-error Field requires one child element.
const EmptyField = <C.Field Label="Name" />;
// @ts-expect-error Field accepts a single element.
const ManyFields = <C.Field Label="Name"><C.Input Value="" /><C.Input Value="" /></C.Field>;
// @ts-expect-error ItemStack is a leaf.
const StackChild = <C.ItemStack Item="a"><C.Text>bad</C.Text></C.ItemStack>;
// @ts-expect-error Mob is a leaf.
const MobChild = <C.Mob Type="a">bad</C.Mob>;
// @ts-expect-error Divider is a leaf.
const DividerChild = <C.Divider><C.Panel /></C.Divider>;
// @ts-expect-error Image is a leaf.
const ImageChild: C.ImageProps["children"] = "bad";
// @ts-expect-error Future glyph props cannot admit strings.
const GlyphChild: C.GlyphProps["children"] = "bad";
// @ts-expect-error A title is an explicit Text element slot.
const Title = <C.TitledPanel Title="bad" />;
// @ts-expect-error A heading is an explicit Text element slot.
const Heading = <C.Callout Heading="bad"
    Kind="Note" />;
// @ts-expect-error Labels belong in Text children.
const Label = <C.Button label="bad" />;
// @ts-expect-error The frame, Inset and Overlap place a tab strip.
const TabPlacement = <C.Tabs X={ 4 } />;
// @ts-expect-error Tabs admits TabButton elements, not bare text.
const TabText = <C.Tabs>bad</C.Tabs>;
// @ts-expect-error TabButton appearances are exactly "recipe" and "subtle".
const TabAppearance = <C.TabButton appearance="pause" />;
// @ts-expect-error Selected is a caller-controlled boolean.
const TabSelected = <C.TabButton Selected="yes" />;
// @ts-expect-error A tab's accessible name is a string.
const TabLabel = <C.TabButton Label={ 1 } />;
// @ts-expect-error Tab labels belong in Text children.
const TabBare = <C.TabButton>Close</C.TabButton>;
const TabAppearances: ReadonlyArray<C.TabButtonAppearance> = [ "recipe", "subtle" ];
const TabIcons = <C.Tabs Overlap={ 4 }>
    <C.TabButton Label="How to Play"
        OnActivate={ () => undefined }
        appearance="subtle"><C.Image Source={ C.TabIcon.Documentation } /></C.TabButton>
    <C.TabButton Disabled
        Label="Close"
        appearance="subtle"><C.Image Source={ C.TabIcon.Close } /></C.TabButton>
</C.Tabs>;
void [ TabPlacement, TabText, TabAppearance, TabSelected, TabLabel, TabBare, TabAppearances, TabIcons ];
// @ts-expect-error No premature Terminal export.
const Terminal = C.Terminal;
// @ts-expect-error Glyph is delivered by its own issue.
const Glyph = C.Glyph;
void [ Bare, NumberChild, ArrayChild, Many, EmptyField, ManyFields, StackChild, MobChild, DividerChild,
    ImageChild, GlyphChild, Title, Heading, Label, Terminal, Glyph ];
