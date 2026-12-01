/**
 * Flattens the core stylesheets of `@bedform/ui` into `Distribution/styles.css`
 * and copies the fonts and icons it references beside it. Public site builds
 * omit the local Cinnangles Ten font.
 *
 * @module @bedform/ui/Tool/build-styles
 *
 * @file      build-styles.mts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MPL-2.0
 */

import { existsSync, readdirSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";

const Root: string = resolve(import.meta.dirname, "..");
const Core: string = resolve(Root, "Source/core");
const Styles: string = resolve(Core, "styles");
const Distribution: string = resolve(Root, "Distribution");
const PublicSite = process.argv.includes("--public-site");
const LocalDisplayFont = "cinnangles-ten.ttf";
const Fonts = resolve(Distribution, "assets/fonts");

/**
 * Lists, in alphabetical order, the core components whose directory holds a
 * stylesheet named after the component.
 *
 * @category Build
 * @since 0.1.0
 */
function GetComponentStyles(): Array<string>
{
    const Directory: string = resolve(Core, "components");

    return readdirSync(Directory, { withFileTypes: true })
        .filter((Entry) => Entry.isDirectory())
        .map((Entry) => Entry.name)
        .filter((Name) => existsSync(resolve(Directory, Name, `${ Name }.css`)))
        .sort();
}

/**
 * Rewrites the asset URLs of a core stylesheet so that they resolve from
 * `Distribution/styles.css`.
 *
 * @category Build
 * @since 0.1.0
 */
function RebaseAssets(Css: string): string
{
    return Css
        .replaceAll("../assets/fonts/", "./assets/fonts/")
        .replaceAll("../../assets/icons/", "./icons/");
}

const ThemeStyles = PublicSite
    ? [ "fonts.css", "tokens.css" ]
    : [ "fonts.css", "fonts-local.css", "tokens.css" ];
const ThemeCss: Array<string> = await Promise.all(
    ThemeStyles.map((File) => readFile(resolve(Styles, File), "utf8"))
);
const ComponentCss: Array<string> = await Promise.all(
    [ resolve(Styles, "reset.css") ]
        .concat(GetComponentStyles().map((Name) => resolve(Core, `components/${ Name }/${ Name }.css`)))
        .map((File) => readFile(File, "utf8"))
);

await mkdir(Fonts, { recursive: true });
await mkdir(resolve(Distribution, "core"), { recursive: true });
await writeFile(
    resolve(Distribution, "styles.css"),
    `@layer theme, base, components, utilities;\n${ RebaseAssets(ThemeCss.join("\n")) }\n` +
    `@layer components {\n${ RebaseAssets(ComponentCss.join("\n")) }\n}\n`
);

// The React components import core/styles.css for its side effect; point it at
// the flattened stylesheet so that applications need not import it themselves.
await writeFile(resolve(Distribution, "core/styles.css"), "@import \"../styles.css\";\n");

if (PublicSite)
{
    await rm(resolve(Fonts, LocalDisplayFont), { force: true });
}
await cp(resolve(Core, "assets/fonts"), Fonts, {
    recursive: true,
    filter: (Path) => !PublicSite || basename(Path) !== LocalDisplayFont
});
await cp(resolve(Core, "assets/icons"), resolve(Distribution, "icons"), { recursive: true });

// Declarations have no use for the stylesheet import, and it would fail to
// resolve under noUncheckedSideEffectImports in applications that check
// library types.
const Declarations: string = resolve(Distribution, "components");
for (const File of await readdir(Declarations))
{
    if (File.endsWith(".d.ts"))
    {
        const Path: string = resolve(Declarations, File);
        const Text: string = await readFile(Path, "utf8");
        await writeFile(Path, Text.replace(/^import "\.\.\/core\/styles\.css";\r?\n/m, ""));
    }
}
