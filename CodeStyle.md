# Bedform code style

This is the single source of truth for code style in the Bedform monorepo: formatting, naming, types, imports, module headers, TSDoc, identifier keys, generated modules and file layout. `AGENTS.md` and `CLAUDE.md` point here and do not repeat these rules. When a style rule changes, change it here only.

Read this file before writing or reviewing code, documentation comments, generators or generated output. Rules marked **(lint)** are enforced by the root [`eslint.config.ts`](eslint.config.ts); the rest are repository rules that lint does not fully check, and they are just as binding.

## Contents

1. [Scope and precedence](#1-scope-and-precedence)
2. [Files, encoding and names on disk](#2-files-encoding-and-names-on-disk)
3. [Formatting](#3-formatting)
4. [Naming](#4-naming)
5. [Types](#5-types)
6. [Imports, exports and runtime boundaries](#6-imports-exports-and-runtime-boundaries)
7. [Module headers](#7-module-headers)
8. [Symbol documentation (TSDoc)](#8-symbol-documentation-tsdoc)
9. [Identifier constants and script-owned keys](#9-identifier-constants-and-script-owned-keys)
10. [Auto-generated modules](#10-auto-generated-modules)
11. [Vendored, adapted and deprecated code](#11-vendored-adapted-and-deprecated-code)
12. [Other languages](#12-other-languages)
13. [Checking your work](#13-checking-your-work)
14. [Known inconsistencies](#14-known-inconsistencies)
15. [Sources](#15-sources)

## 1. Scope and precedence

- These rules cover every hand-written TypeScript and JavaScript module in the repository: `Package/`, `Addon/`, `Application/`, `Script/`, `Website/` and `Documentation/`, including tools, tests, fixtures, TSX and declarations.
- The root `eslint.config.ts` is the enforced baseline. A workspace config, such as `Addon/DocumentationProbe/eslint.config.mjs`, extends it and may only relax rules for a stated reason, such as plain JavaScript that cannot carry type annotations.
- `Package/Cinnabar` is a vendored Rust and Go fork. It follows its own [`Package/Cinnabar/AGENTS.md`](Package/Cinnabar/AGENTS.md), plus this file for any Bedform-owned TypeScript in it. See [section 11](#11-vendored-adapted-and-deprecated-code) for the other vendored and adapted code.
- When you edit a file, keep its existing local style wherever this guide leaves room, for example its interface brace style. Do not reformat code that is unrelated to your change.

## 2. Files, encoding and names on disk

- **Encoding and whitespace** ([`.editorconfig`](.editorconfig), [`.gitattributes`](.gitattributes)): UTF-8, LF line endings (`* text eol=lf`), 4-space indentation, no trailing whitespace and a final newline in every file.
- **LF from tools.** On this Windows machine, Python's `open(path, "w")` writes CRLF. Always pass `newline="\n"`, or edit with Node or the editor tools instead. The Write and Edit tools turn a typed `﻿` escape into a literal BOM character, so insert such characters with Node's `String.fromCharCode`.
- **Directory names** are singular PascalCase: `Script`, `Tool`, `Test`, `GameTest`, `Catalog`, `Documentation`, `Example`, `Public`, `Preview`, `Fixture`. Nested source directories follow the same rule, for example `Runtime`, `Domain`, `Bedrock` and `Data`. Packages that already use `Source` keep it, and compiled output goes in `Distribution`.
- **Bedrock's own layout keeps its required spelling:** `behavior_packs`, `resource_packs`, pack contents such as `items` and `textures`, and the `scripts/` entry directory. A generated entry is named `main.Generated.js`, as in `Addon/BedformCommon`. Reference snapshots, dependency directories, generated outputs and application metadata directories also keep their existing layout.
- **ReadMe and license files.** New files are named `ReadMe.md` and `License.md`, the owner's chosen spellings, not `README.md` or `LICENSE`.
- **Module file names.** Package and add-on modules use PascalCase file names (`Access.ts`, `WidgetArt.mts`). Conventional entry names stay lowercase (`index.ts`, `jsx-runtime.ts`, `jsx-dev-runtime.ts`). No written rule covers other cases (see [section 14](#14-known-inconsistencies)), so match the neighbouring files.
- **TypeScript for tooling.** Hand-written Node utilities, tests, fixtures and ESLint configurations are TypeScript: ESM utilities use `.mts`, other modules use `.ts`. Generated JavaScript in add-on packs, `dist`, `Distribution` and Bridge's `lib` stays JavaScript. Run utilities with `node --import tsx` and host tests with `node --import tsx --test`. More detail is in [`Script/TypeScriptTooling.md`](Script/TypeScriptTooling.md).
- **Generated file names** carry the `.Generated` suffix ([section 10](#10-auto-generated-modules)).

## 3. Formatting

All of these are **(lint)** rules. The editor does not format on save (`.vscode/settings.json`), so write code that already conforms.

| Aspect | Rule |
| --- | --- |
| Indentation | 4 spaces. |
| Line length | 110 columns. Lines ending in a long `import … from "path";` are exempt. `rustfmt.toml` uses the same limit. |
| Braces | Allman: the opening brace goes on its own line. A block may stay on a single line when it fits (`allowSingleLine`). |
| Curly braces | Always required, even for one-statement `if`, `for` and `while` bodies (`curly: all`). |
| Quotes | Double quotes. Quote property names only when necessary (`quote-props: as-needed`). |
| Semicolons | Always. |
| Trailing commas | Never. |
| Array brackets | Spaces inside: `[ 1, 2 ]`, `[ "a" ]`. |
| Object literals | Each property on its own line. Single-line `{ a, b }` objects with two or more properties are rejected (`object-property-newline`). |
| Object keys | Sorted ascending, case-sensitive (uppercase before lowercase) in objects with two or more keys. A blank line starts a new sorted group. |
| Arrow functions | Always parenthesize parameters: `(x) => …`. Spaces around `=>`. |
| Declarations | One variable per declaration (`one-var: never`). One statement per line. |
| Blank lines | At most one blank line in a row, none at the start of a file, and a blank line after every block-like statement (`if`, `for`, function and so on) before the next statement. |
| Operators and keywords | Spaces around infix operators and keywords. No space between a function name and its call parentheses. A chained `.` goes at the start of the continued line (`dot-location: property`). |
| Numbers | Numeric separators in groups of three for literals of four or more digits: `1_000`, `65_536`. |
| JSX | One prop per line. Spaces inside braces: `Value={ value }`. |
| Console | Only `console.warn` and `console.error`. Tools under `Tool/` and `Script/` may use any console method. |

```ts
const Fallback: Array<number> = [ 0, 1_000, 65_536 ];

const Limits = Object.freeze({
    Distance: 32,
    Reach: 3
} as const);

/**
 * Returns the highest alpha among the tints, or the minimum when every tint is fainter.
 *
 * @category Getter
 * @since 1.0.0
 */
export function Brightest(tints: ReadonlyArray<Beam.Tint>, minimum: number): number
{
    let best = minimum;

    for (const tint of tints)
    {
        if (tint.Alpha > best)
        {
            best = tint.Alpha;
        }
    }

    return best;
}
```

## 4. Naming

- **Constants** are PascalCase, never `UPPER_SNAKE_CASE`. This covers module-level and exported constants and frozen records (`MaxTimerMillis`, `EntityProperty`). Local variables and parameters are usually camelCase, as in existing code.
- **Bedform's own public API** is PascalCase: functions (`CreateController`, `Make`, `Patch`, `Replace`), functional constructors (`Vector3(x, y, z)`, `Vector3Unsafe`), namespaces, and interface and object members (`MaxPlayers`, `LockTo`).
- **Mirrored and ported APIs keep their upstream names.** The Effect port keeps Effect's public names (`map`, `isSome`, `dual`). Ink props keep Ink's camelCase names, and `@bedform/<name>` mirrors keep `@minecraft/<name>` names (`world`) where they shadow them.
- **Types** (lint): types, interfaces, classes, enums and namespaces are PascalCase and must start with an uppercase letter followed by a lowercase letter, so `HttpClient`, not `HTTPClient`. Type aliases may also be all-caps (`JSON`), and a type alias may have a leading underscore (`_Internal`).
- **Type parameters** (lint) are either a single `A`, `E`, `K`, `R` or `S` (Effect's names) or a PascalCase word such as `Value` or `Element`. `T` and `TValue` are rejected.
- **Unused bindings** (lint): prefix an unused parameter with `_`. A deliberately ignored variable is named exactly `_`.
- **`@category` names** are PascalCase, singular where natural ([section 8](#8-symbol-documentation-tsdoc)).
- **Script-owned keys** live in frozen PascalCase records ([section 9](#9-identifier-constants-and-script-owned-keys)).

## 5. Types

### Nested object types

Do not give a property of an interface or object type alias an inline object type. Declare that type as an interface in a namespace with the same name as the containing type. Place the namespace directly above the containing type and its TSDoc comment, and refer to the interface as `Owner.Member`:

```ts
export namespace Settings
{
    /**
     * Server settings; unknown existing fields are retained on writes.
     *
     * @category Configuration
     * @since 1.0.0
     */
    export interface Server
    {
        path?: string;
    }
}

/**
 * Nested user settings.
 *
 * @category Configuration
 * @since 1.0.0
 */
export interface Settings
{
    server?: Settings.Server;
}
```

- Name the interface after the property in PascalCase: `"minecraft:block_placer"` becomes `MinecraftBlockPlacer`.
- Apply the rule recursively. An object type inside an extracted interface goes in a nested namespace named after that interface, and the interface refers to it as `Server.Member`.
- Export the namespace exactly when the containing type is exported, because TypeScript requires merged declarations to agree. The interfaces inside are always exported, so each one needs TSDoc ([section 8](#8-symbol-documentation-tsdoc)).
- Put the namespace's opening brace on its own line. Write the interface body in the surrounding file's brace and line style.
- If a file is generated, change its generator to emit the same declarations.
- A type declared inside a function cannot merge with a namespace, so leave such a type as it is.
- The rule covers properties only. An object type inside a union or as a type argument, such as `string | { readonly id: string }`, is allowed.

### Other type rules

- **Arrays** (lint): use the generic form, `Array<T>` and `ReadonlyArray<T>`, never `T[]`.
- **Annotations** (lint): parameters, arrow-function parameters, class member variables and property declarations need explicit type annotations. Ordinary variables and destructuring may rely on inference.
- **Namespaces** are allowed (`@typescript-eslint/no-namespace` is off), and `any` is not a lint error. Prefer precise types anyway.
- **Partial results.** Effect-based Bedform modules, such as the spatial math, return `Option` for partial results instead of `undefined` unions. They also freeze their values and results and never modify caller-owned inputs. Follow the conventions of the module you are extending.
- **Compiler settings.** Tooling compiles with `strict` (`tsconfig.tools.base.json`). Each package's `tsconfig*.json` sets its own runtime `lib`. Do not add DOM or Node globals to Bedrock runtime code ([section 6](#6-imports-exports-and-runtime-boundaries)).

## 6. Imports, exports and runtime boundaries

- **Import order** (lint `sort-imports`): sort declarations by member kind, in the order side-effect imports, namespace imports (`* as`), multi-member imports, then single-member imports. Within each kind, sort by the first local name, case-sensitively (uppercase before lowercase). Sort members inside braces the same way.
- **Specifiers.** Package sources compiled by `tsc` import sibling modules with `.js` specifiers (`"./ComponentTypes.js"`). Tools run by `tsx` may import `.ts` and `.mts` paths directly (`allowImportingTsExtensions`).
- **No TSDoc on re-exports.** Never attach a TSDoc comment to a re-export statement, such as `export { DefaultTint, OrientedSuffix, ParticleVariable, Tint } from "bedform/Canvas/Surface";`. Document each symbol at its original declaration.
- **Runtime boundaries.**
  - Bedrock runtime modules (add-on `Script/`, Bedform's runtime and pure entry points) must not import Node, browser or host-only modules.
  - Pure and root entry points must stay free of Bedrock runtime imports and event subscriptions, so that they load anywhere.
  - Keep host tools (builders, CLIs, generators) outside Bedrock runtime import paths.
  - **(lint)** Add-on `Script/` code may not import `@minecraft/server-gametest`, `Test/` or `GameTest/` modules. `GameTest/` code may.
- **Bedform's world.** Where Bedform's extended `world` is available (from `@bedform/server`), import it instead of `world` from `@minecraft/server`. A planned lint rule, `prefer-bedform-world` ([`Plan/Bedform_Lint_Prompt.md`](Plan/Bedform_Lint_Prompt.md)), will enforce this.

## 7. Module headers

Every TypeScript module in `Addon/` and `Package/` must begin with a TSDoc header that gives a meaningful description specific to that module. This includes tools, tests, TSX files and declarations. `Application/` and `Script/` TypeScript uses the same header (lint `jsdoc/require-file-overview` requires a file overview in every linted file):

```ts
/**
 * Strict rigid Bedrock cuboid ingestion and one-time coordinate conversion.
 *
 * @module bedform/Build/Geometry
 *
 * @file      Geometry.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */
```

- **`@module`** is the owning `package.json` name followed by the module's path relative to its `src/` or `Source/` directory. When there is no such source directory, use the path relative to the package root, keeping directories such as `Script/`, `Test/`, `Tool/` or `Public/`. Use forward slashes and omit the TypeScript extension (including `.d.ts` and `.d.mts` for declarations). Keep filename components such as `.Generated`, `.test` and `.types`. Lint checks that the value starts with the package name (`@sorrell/jsdoc-module-name-package`).
- **`@file`** is the actual file name, including its extension. Lint checks this, and `--fix` corrects it (`@sorrell/jsdoc-file-name`).
- **`@license`** must match the nearest `package.json` `license` field (`@sorrell/jsdoc-package-license`). The lint config defines the exceptions: `@bedform/effect`'s BSD-3-Clause `Unit` and rational modules, and root tools whose license is `SEE LICENSE IN License.md`. Preserve upstream license and attribution notices separately, for example MPL-2.0 for `@bedform/ui`'s adapted Ore UI components.
- **`@author` and `@copyright`** must always be exactly as shown, including the fixed year 2026. Align the values of the final four tags exactly as shown.
- **Tag order** (lint): `@module`, then `@internal` if present, then `@file`, `@author`, `@copyright`, `@license`.
- **No `@category` or `@since`** in a module header. Those tags describe symbols only.
- **Placement.** The header is the first content in the file, before imports, lint directives and reference directives. Exceptions:
  - An executable keeps its shebang as line 1, immediately followed by the header with no blank line (`Package/Bedform/Source/Bin.ts`). Lint allows this.
  - A React `"use client"` directive must come first, so the header follows it.

## 8. Symbol documentation (TSDoc)

### Required content

- **Which symbols.** Give every symbol flagged by `jsdoc/require-jsdoc` a TSDoc comment. That means every exported type alias, interface, enum, variable, function and class, including the interfaces inside an extracted namespace ([section 5](#5-types)).
- **Prose, not tags.** Do not use `@param` or `@returns`. Describe parameters, results and other relevant behavior in prose.
- **`@throws`.** Document what a symbol throws, with the type in braces and spaces inside: `@throws { RangeError }`, followed by a description (lint `require-throws`, `require-throws-type`, `require-throws-description`).
- **Ending.** End every symbol-level comment with a blank line, one appropriate `@category` tag and then `@since`:

```ts
/**
 * Parses a facing name such as "north" into its unit vector, or none for an unknown name.
 *
 * @throws { TypeError } When the name is not a string.
 *
 * @category Converting
 * @since 1.0.0
 */
```

### `@since`

- **Version source.** Use the current version of the relevant add-on or package, read from its `package.json`.
- **Format.** Use `MAJOR.MINOR.PATCH` only. Never use prerelease suffixes (`-alpha.*`, `-beta.*`, `-rc.*` or any other identifier) or build metadata (`+…`). Package version `1.0.0-alpha.1` uses `@since 1.0.0`.
- **Mirrors.** `@bedform/<name>` mirrors use the `MAJOR.MINOR.PATCH` of the mirror's version, for example `@since 2.11.0` in `@bedform/server`.
- **Generators.** A generator may pin the `@since` it emits to a constant, so that a pack version bump does not leave tracked output stale. For example, `Addon/BedformCanvas/Tool/WidgetArt.mts` declares `const Since = "1.0.1"`.

### Description style (lint)

- A description starts with an uppercase letter (or a digit or backtick) and ends with a period, question mark or exclamation mark (`jsdoc/match-description`).
- It must say more than the symbol's name (`jsdoc/informative-docs`). Blank blocks and blank descriptions are rejected.
- Use no `{*}` or `{Function}` types (`jsdoc/reject-any-type`, `jsdoc/reject-function-type`) and no default values in tags (`jsdoc/no-defaults`).
- The custom block tag `@note` is allowed.

### `@category` conventions

`@category` groups exported APIs by **semantic purpose**, following the conventions of the [Effect](https://github.com/Effect-TS/effect) library, with the naming rules below taking precedence. Categories describe what an API does or represents, not its implementation, name or source location.

#### Naming rules

- Use exactly one `@category` tag per documented symbol.
- Always use PascalCase, with no spaces or separators: `Constructor`, `ErrorHandling`, `ResourceManagement`, `UtilityType`.
- Prefer singular nouns: `Model`, not `Models`; `Guard`, not `Guards`; `Constant`, not `Constants`. Use a plural only when the singular would be semantically incorrect, unnatural or misleading.
- Prefer gerunds for families of operations: `Mapping`, `Filtering`, `Converting`, `Combining`.
- Keep conventional acronym capitalization: `TypeID`, `JSONSchema`.
- Reuse established category names across packages whenever their meanings are equivalent. Do not create a new category when an existing one fits.
- Avoid vague categories such as `Utility`, `Helper`, `Common`, `Miscellaneous` or `Other`.
- Do not use the enclosing module, namespace or package name as the category merely because the API belongs to it.

#### Common categories

These are examples, not an exhaustive or mandatory list. Prefer a more specific established category when it communicates the API's purpose better.

- **Types and definitions:** `Model`, `UtilityType`, `Schema`, `Interface`, `Symbol`, `TypeID`
- **Creation and values:** `Constructor`, `Constant`, `Instance`, `Factory`
- **Inspection and extraction:** `Guard`, `Predicate`, `Getter`, `Accessor`
- **General operations:** `Combinator`, `Mapping`, `Filtering`, `Combining`, `Merging`, `Zipping`, `Sequencing`, `Folding`, `Splitting`
- **Transformations:** `Converting`, `Transforming`, `Encoding`, `Decoding`, `Serialization`
- **Control flow:** `Generator`, `PatternMatching`, `ErrorHandling`, `Repetition`, `Running`
- **Effect and dependency management:** `Service`, `Tag`, `Layer`, `Context`, `ResourceManagement`
- **Additional concepts:** `Error`, `Configuration`, `Annotation`, `Tracing`, `Metric`, `Logging`, `Testing`

#### Semantic distinctions

- `Model`: types, interfaces and classes representing domain data or primary API structures.
- `UtilityType`: type-level transformations, extraction helpers and other TypeScript type utilities.
- `Schema`: schema definitions, builders and schema-related APIs.
- `Constructor`: functions or values used to create instances of a type or abstraction.
- `Factory`: functions that produce or configure objects, services or other reusable abstractions.
- `Combinator`: functions that compose or combine abstractions when no more specific operation category fits.
- `Guard`: functions that narrow TypeScript types through type predicates.
- `Predicate`: functions that test conditions and return booleans without necessarily narrowing types.
- `Getter`: functions that retrieve or extract values.
- `Accessor`: functions that provide access to contextual services or environmental dependencies.
- `Converting`: functions that convert between representations or abstractions.
- `Mapping`: functions that transform contained values while preserving the surrounding abstraction.
- `Filtering`: functions that selectively retain, remove or partition values.
- `Error`: error types, classes and data structures.
- `ErrorHandling`: functions that recover from, catch or otherwise handle failures.
- `Service`: service abstractions and contracts.
- `Tag`: dependency-injection tags identifying services.
- `Layer`: definitions that construct or provide services and their dependencies.

#### Choosing a category

1. Determine the API's primary purpose from its public contract and behavior.
2. Look at related exports in the same module and neighbouring modules for established categories.
3. Prefer an existing, semantically accurate category over a new one.
4. When several categories are plausible, choose the one that best describes how consumers use the API.
5. Prefer the singular form unless it would be unnatural, misleading or semantically incorrect.
6. Introduce a domain-specific category only when it represents a meaningful, reusable group of related APIs and improves documentation navigation.
7. Keep category terminology consistent across the whole monorepo, including across package boundaries.

Do not invent categories to make an API look uniquely classified. Categories are coherent families of APIs, not individual functions. When you modify existing documentation, keep established categories unless they are incorrect or inconsistent with these conventions. Normalize a category that is lowercase, contains spaces or is needlessly plural (`Types` becomes `Model` or another fitting singular category).

```ts
/**
 * Creates a new instance.
 *
 * @category Constructor
 * @since 1.0.0
 */
export const make = …;

/**
 * Determines whether the value satisfies a type predicate.
 *
 * @category Guard
 * @since 1.0.0
 */
export const isSome = …;

/**
 * Represents an error encountered during parsing.
 *
 * @category Error
 * @since 1.0.0
 */
export class ParseError
{
    // …
}
```

(These examples use Effect-port names. Bedform's own API would be `Make`, `IsSome` and so on; see [section 4](#4-naming).)

## 9. Identifier constants and script-owned keys

Write each key that scripts own exactly once, as a member of an exported record that is frozen and `as const`. Everywhere else, import the record instead of repeating the string literal:

```ts
export const EntityProperty = Object.freeze({
    Reset: "bedform:physics_reset",
    Sequence: "bedform:physics_sequence"
} as const);

entity.setProperty(EntityProperty.Sequence, sequence);
```

- **What counts.** Script-owned keys are dynamic-property identifiers and prefixes, tag and ticking-area prefixes, script-event identifiers, scoreboard objectives and server-variable names.
- **Where they live.**
  - Group keys by kind (`EntityProperty`, `DynamicProperty`, `DynamicPropertyPrefix`, `TagPrefix` and so on) in the keys module next to the package's or add-on's scripts, such as `Package/Bedform/Source/keys.ts`.
  - Keys that only GameTests use go in `GameTest/keys.ts`.
  - Keys of a public contract that other packs consume go in that contract's `Public/` module.
  - Protocol keys of a shared contract go in that contract module, for example `Workflow/Protocol`'s `ServerSecret` and `ServerVariable`.
- **Suffixed keys.** Build a suffixed key from its prefix member: `DynamicPropertyPrefix.Machine + id`.
- **Saved data.** Worlds store dynamic-property keys, so changing a key's text changes saved data. In the same change, migrate existing worlds after backing them up.
- **Single constants.** An identifier constant that belongs to no group is a PascalCase string `as const`: `export const Probe = "bedform:probe" as const;`.
- **Pack JSON identifiers.** Content identifiers defined by pack JSON, such as block, item and entity IDs and block-state names, may stay literals.
- **Generators too.** These rules apply to generators and the code they emit.
- **One source for shared values.** Keep any other shared value (versions, sizes, paths) in one constant, manifest or generated file, and have tools read it. For example, validators read pack versions from `package.json`; never hard-code a pack version in tooling.

## 10. Auto-generated modules

- **File names.** Name every auto-generated JavaScript and TypeScript module that belongs to this monorepo with the case-sensitive suffix `.Generated` immediately before its extension: `Example.Generated.ts`, `Example.Generated.jsx`, `Example.Generated.d.ts`. A generated `index.ts` keeps that exact name. When you rename an output, update its generator and every reference, including imports and manifests.
- **Lint directive.** Every generated module starts with `/* eslint-disable */`, preceded by its module header when it has one. Leave exactly one blank line before and after the directive, including a leading blank line when there is no header. Keep any required shebang as the first line.
- **Header.** Generators that emit TypeScript modules belonging to this monorepo must emit the following header. This includes generated declarations and modules internal to packages such as Bedform. Bedform generators that emit modules for arbitrary consumer add-ons are exempt.

```ts
/**
 * A meaningful description of the module.
 *
 * This module is auto-generated by Tool/generate.mts.
 *
 * @module PACKAGE_NAME/PATH/FROM/PACKAGE/ROOT/TO/MODULE/WITHOUT/FILE/EXTENSION
 *
 * @file      FILE_NAME.Generated.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

/* eslint-disable */

export const Example = "generated code starts here";
```

- **Header contents.**
  - The note names the actual generator by its path relative to its add-on or package root.
  - Set `@module` and `@file` by the rules in [section 7](#7-module-headers), stripping a leading `src/` or `Source/` from the output path.
  - Always emit exactly `@author    Gage Sorrell <gage@sorrell.sh>` and `@copyright (c) 2026 Gage Sorrell`.
  - Never emit `@category` or `@since` in the header.
  - Keep the blank comment line between the auto-generation note and `@module`.
- **Change the generator, not the output.** Implement every header, naming and declaration rule in the generator itself, then regenerate the tracked outputs. Editing only generated files is not enough.
- **Keep the blanket exemption.** Keep `/* eslint-disable */` even when a generated module currently has no lint violations. The root config turns off unused-disable reporting for `*.Generated.*` files and for generated mirror entry modules.
- **Same rules as hand-written code.** Generated symbols follow the same naming, nested-type, TSDoc and key rules as hand-written code.

## 11. Vendored, adapted and deprecated code

- **`@bedform/effect`** (`Package/Effect`) ports Effect.
  - It keeps upstream algorithms, overloads and public names.
  - It still uses repository headers, `.js` specifiers, `@since 1.0.0`, PascalCase private constants and namespace-extracted nested types. The lint config allows upstream protocol names (`unifySymbol`, `typeSymbol`, `ignoreSymbol`) and keyword-escape aliases (`let_`, `try_`, `void_`, `Array_`).
  - Tag-only upstream comments use a generic description and `@category Utilities`.
  - [`Package/Effect/PROVENANCE.md`](Package/Effect/PROVENANCE.md) records each adaptation.
- **`@bedform/ui`** (`Package/BedformUI`) adapts `katorlys/OreUI` under MPL-2.0. Keep the MPL-2.0 license and upstream attribution in its headers. It has not yet been brought fully into line with this guide (Beads `Bedform-bp9`).
- **`Package/Cinnabar`** follows its own `AGENTS.md`, including Rust and Go conventions, `clippy.toml` and its 1,000-line file limit.
- **Deprecated code.** `Package/Deprecated/*` and `Script/Deprecated/*` are kept for reference and for existing consumers. Do not restyle them unless you are changing them anyway.

## 12. Other languages

- **Rust** (the Launcher's `Application/Launcher/Host`): `rustfmt` with `max_width = 110`, and Clippy with `-D warnings`. `npm run host:lint --workspace @bedform/application` checks both.
- **C++23** (the Launcher's `Native/`): no written style yet. Follow `.editorconfig` and the existing files: a `//` comment header giving the file's purpose and `// (c) 2026 Gage Sorrell. MIT License.`, then the file's own header, other `#include "Bedform/…"` headers and finally standard headers.
- **JSON, Markdown, PowerShell and the rest**: follow `.editorconfig` (4 spaces, LF, UTF-8, final newline).
- **Generated pack JSON**: BDS rejects integral literals for float entity properties, and `JSON.stringify` writes `0.0` as `0`. Generators must emit fractional values such as `0.0001` or `[-180.5, 180.5]` for float `default` and `range`.

## 13. Checking your work

- Lint uses the root config: `npm run lint --workspace <name>` (for example `bedform`, `@bedform/effect`, `bedform-canvas`, `@bedform/application`) or `npx eslint <paths>` from the repository root.
- `npm run verify --workspace bedform`, `--workspace @bedform/effect` and `--workspace @bedform/server` run typecheck, tests and lint together. `npm run typecheck:tools` typechecks every workspace's tools.
- Run `eslint --fix` only on files you own in the current change. Some packages carry existing lint debt, and `--fix` would rewrite unrelated code.
- After changing a generator, regenerate its outputs and run the package's freshness check, if it has one.

## 14. Known inconsistencies

These are recorded so that agents neither copy the deviation nor "fix" it across the repository uninvited.

- **Keys module name.** The rule names `keys.ts`, but several modules use `Keys.ts`: `Package/Bedform/Source/Diagetic/Keys.ts` and the demo add-ons' `Script/Keys.ts`. Follow the existing name in the package you are working in; use `keys.ts` for a new one.
- **ReadMe spelling.** About 40 tracked files are still named `README.md`. New files use `ReadMe.md`. Rename existing files only when asked.
- **Module file names.** Package modules are PascalCase, but root `Script/` tools use kebab-case (`bump-version.mts`, `sync-minecraft-mirrors.mts`). Match the directory.
- **Interface braces.** Some modules write interface bodies K&R style (`export interface Request {`) and others Allman. Lint does not check this, so follow the file.
- **Open lint work.**
  - `Bedform-fuvl`: shebang header layout. The config now excludes `@module` blocks from `jsdoc/lines-before-block`; confirm before closing.
  - `Bedform-bp9`: `@bedform/ui` conventions.
  - `Bedform-m0u`, `Bedform-zmg`, `Bedform-yur.10` and `Bedform-b4l`: workspace lint failures.

## 15. Sources

This guide consolidates, and replaces as the authority:

- the style sections that `AGENTS.md` and `CLAUDE.md` used to hold (TSDoc, `@category`, module headers, generated modules, nested object types, identifier constants), which had drifted apart;
- the root `eslint.config.ts`, `.editorconfig`, `.gitattributes`, `.vscode/settings.json`, `Application/Launcher/Host/rustfmt.toml` and `@sorrell/eslint-plugin`'s rules;
- `Script/TypeScriptTooling.md` (directory names, TypeScript tooling) and `Package/Effect/PROVENANCE.md` (port naming);
- the "Conventions" sections of `Plan/*.md`, which restate these rules for individual features;
- Beads memories `python-writes-crlf-on-windows`, `canvas-particle-depth` and `bds-float-property-literals`;
- Beads issues `Bedform-x5o` (`.Generated` names), `Bedform-03k`, `Bedform-w18` and `Bedform-v3a` (no TSDoc on re-exports), `Bedform-9s5.3` (`ReadMe.md` and `License.md`), `Bedform-cfw.1` (PascalCase functional constructors), `Bedform-fuvl` and `Bedform-bp9`.

The ESLint config is the authority for any rule marked **(lint)**. If this file and the config disagree, report the discrepancy and fix one or the other in the same change.
