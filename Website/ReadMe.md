# Bedform web workspaces

| Vercel project | Project root | npm workspace |
| --- | --- | --- |
| `bedform-website` | `Website/Landing` | `@bedform/website` |
| `bedform-docs` | `Documentation/BedformUI` | `@bedform/ui-documentation` |
| `bedform-blog` | `Website/Blog` | `@bedform/blog` |

## Local builds

Use Node 24.19.0 and npm 12.1.0. From the repository root, install the web workspaces and their shared UI library from the root lockfile.

```sh
npm ci --ignore-scripts --workspace @bedform/ui --workspace @bedform/website --workspace @bedform/ui-documentation --workspace @bedform/blog
```

Run the following commands from the repository root. Each app builds `@bedform/ui` in public-site mode before development, typechecking, or a production build. The public stylesheet uses Minecraft Regular and the existing display-font fallbacks.

```sh
npm run dev --workspace @bedform/website
npm run typecheck --workspace @bedform/website --workspace @bedform/ui-documentation --workspace @bedform/blog
npm run build --workspace @bedform/website --workspace @bedform/ui-documentation --workspace @bedform/blog
```

To run another app locally, pass its workspace name to `npm run dev`. The standard UI workspace build remains available for local consumers with the Cinnangles Ten font.

## Documentation content

The docs workspace serves `https://docs.bedform.dev`. Its canonical sections are `/docs/framework/`, `/docs/api/`, and `/docs/ui/`. Edit framework guides in `Package/Bedform/Documentation` and the framework README, and edit API package guides in their package READMEs. The docs build stages those files for Fumadocs search and navigation. The UI guides and runnable component examples live in `Documentation/BedformUI/content/docs/ui`.

The docs project uses the Next.js runtime to serve permanent `/OreUI` redirects and Markdown aliases. After building, run `npm run start --workspace @bedform/ui-documentation` to check the production site locally.

## Vercel builds

Set each project's Root Directory from the table and select the Next.js preset and Node.js 24.x. Enable **Include source files outside of the Root Directory in the Build Step** so the build can access the root lockfile, UI workspace, and shared brand assets. [Vercel monorepo settings](https://vercel.com/docs/monorepos/monorepo-faq#can-i-share-source-files-between-projects-are-shared-packages-supported)

Set the **Install Command** for each project to the line below, substituting its npm workspace from the table for `<site-workspace>`. The command runs from the project's Root Directory, two levels below the repository root. `--ignore-scripts` skips the Windows-only root postinstall.

```sh
cd ../.. && npx --yes npm@12.1.0 ci --ignore-scripts --workspace @bedform/ui --workspace <site-workspace>
```

Set the **Build Command** to the following. npm runs the workspace's `prebuild` hook, which explicitly invokes `npm run build:public-site --workspace @bedform/ui` before Next.js starts. For the documentation workspace, the Next.js MDX plugin generates the content collections during the build.

```sh
npx --yes npm@12.1.0 run build
```
