import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const siteRoot = fileURLToPath(new URL("../", import.meta.url));
const repository = path.resolve(siteRoot, "../..");
const content = path.join(siteRoot, "content/docs");
const readme = "Package/Bedform/ReadMe.md";
const guideDirectory = "Package/Bedform/Documentation";
const pages = {};

async function writePage(slug, source, title, body, description) {
  const frontmatter = { title, ...(description ? { description } : {}) };
  const yaml = Object.entries(frontmatter)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
    .join("\n");

  await writeFile(path.join(content, `${slug}.md`), `---\n${yaml}\n---\n\n${body.trim()}\n`);
  pages[`${slug}.md`] = source;
}

async function readSource(source) {
  return (await readFile(path.join(repository, source), "utf8")).replaceAll("\r\n", "\n");
}

function splitTitle(markdown) {
  const [heading, ...body] = markdown.split("\n");
  if (!heading.startsWith("# ")) throw new Error(`Expected a Markdown title, found "${heading}"`);
  return [heading.slice(2).replace(/^`(.*)`$/, "$1"), body.join("\n")];
}

function sectionOffset(markdown, heading) {
  const offset = markdown.indexOf(`\n## ${heading}\n`);
  if (offset < 0) throw new Error(`Missing Bedform README section "${heading}"`);
  return offset;
}

const [, framework] = splitTitle(await readSource(readme));
const installation = sectionOffset(framework, "Installation");
const usage = sectionOffset(framework, "Usage");
const math = sectionOffset(framework, "Immutable vectors");
const physics = sectionOffset(framework, "Physics asset compiler");

await writePage("framework/overview", readme, "Framework overview", framework.slice(0, installation));
await writePage("framework/installation", readme, "Installation",
  framework.slice(installation, usage).replace(/^\n## Installation\n/, ""),
  "Install the Bedform framework and command-line tools for Minecraft Bedrock add-ons.");
await writePage("framework/usage", readme, "Usage and development", framework.slice(usage, math));
await writePage("framework/spatial-math", readme, "Spatial math", framework.slice(math, physics));
await writePage("framework/physics", readme, "Physics", framework.slice(physics),
  "Compile physics assets, query collisions, and simulate rigid bodies.");

for (const filename of (await readdir(path.join(repository, guideDirectory))).sort()) {
  if (!filename.endsWith(".md")) continue;
  const source = `${guideDirectory}/${filename}`;
  const [title, body] = splitTitle(await readSource(source));
  await writePage(`framework/${filename.slice(0, -3)}`, source, title, body);
}

const publicPackages = new Map();

for (const directory of (await readdir(path.join(repository, "Package"), { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort()) {
  const packageDirectory = `Package/${directory}`;
  const manifest = await readSource(`${packageDirectory}/package.json`).then(
    JSON.parse,
    (error) => {
      if (error.code !== "ENOENT") throw error;
      return null;
    },
  );
  if (manifest && !manifest.private) publicPackages.set(manifest.name, manifest);
  if (!manifest?.name.startsWith("@bedform/")) continue;
  const counterpart = manifest.name.replace("@bedform/", "@minecraft/");
  const mirror = manifest.peerDependencies?.[counterpart] ?? manifest.dependencies?.[counterpart];
  if (!mirror && manifest.name !== "@bedform/effect") continue;

  const source = `${packageDirectory}/ReadMe.md`;
  const [title, body] = splitTitle(await readSource(source));
  const slug = manifest.name.slice("@bedform/".length);
  await writePage(`api/${slug}`, source, title, body, manifest.description);
}

// Preserve each section's authored .mdx and metadata when removing stale guides.
for (const section of ["framework", "api"]) {
  const directory = path.join(content, section);
  for (const file of await readdir(directory, { withFileTypes: true })) {
    if (file.isFile() && file.name.endsWith(".md") && !Object.hasOwn(pages, `${section}/${file.name}`)) {
      await rm(path.join(directory, file.name), { force: true });
    }
  }
}

// The header's package menu lists every public package once, linked to a page
// that exists, with descriptions taken verbatim from each package manifest.
async function hasPage(href) {
  const match = /^\/docs\/(.+?)\/?$/.exec(href);
  if (!match) return false;
  const slug = path.join(content, match[1]);
  for (const candidate of [`${slug}.md`, `${slug}.mdx`, path.join(slug, "index.mdx"), path.join(slug, "index.md")]) {
    try {
      await readFile(candidate);
      return true;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  return false;
}

const menuConfig = JSON.parse(await readFile(path.join(siteRoot, "package-menu.json"), "utf8"));
const listed = new Set();
const packageMenu = [];
for (const column of menuConfig.columns) {
  const entries = [];
  for (const { name, href, card } of column.packages) {
    const manifest = publicPackages.get(name);
    if (!manifest) throw new Error(`package-menu.json lists "${name}", which is not a public package under Package/`);
    if (listed.has(name)) throw new Error(`package-menu.json lists "${name}" more than once`);
    if (card !== "large" && card !== "compact") throw new Error(`package-menu.json gives "${name}" an unknown card size "${card}"`);
    if (!(await hasPage(href))) throw new Error(`package-menu.json links "${name}" to "${href}", which has no page`);
    if (card === "large" && typeof manifest.description !== "string") {
      throw new Error(`"${name}" needs a package.json description for its large menu card`);
    }
    listed.add(name);
    entries.push({ name, href, card, ...(card === "large" ? { description: manifest.description } : {}) });
  }
  packageMenu.push({ title: column.title, color: column.color, packages: entries });
}
const unlisted = [...publicPackages.keys()].filter((name) => !listed.has(name));
if (unlisted.length > 0) throw new Error(`Add these public packages to package-menu.json: ${unlisted.join(", ")}`);

await mkdir(path.join(siteRoot, ".generated"), { recursive: true });
await writeFile(path.join(siteRoot, ".generated/repository-docs.json"), JSON.stringify(pages, null, 2));
await writeFile(path.join(siteRoot, ".generated/package-menu.json"), JSON.stringify(packageMenu, null, 2));
