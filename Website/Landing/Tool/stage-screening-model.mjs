/**
 * Stages the NSFWJS MobileNetV2Mid graph model from the pinned `nsfwjs` package into
 * `public/models/nsfwjs-<version>/mobilenet_v2_mid/`, so the site serves it itself and never fetches
 * it from a third-party CDN. The package ships the model as UMD modules holding the model JSON and
 * base64 weight shards; this writes them back out as `model.json` and binary shards, which are about a
 * third smaller to download.
 */

import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(root, "package.json"));

const pinned = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).dependencies?.nsfwjs;
let packageDirectory = dirname(require.resolve("nsfwjs"));
while (!IsPackage(packageDirectory)) {
  const parent = dirname(packageDirectory);
  if (parent === packageDirectory) {
    throw new Error("Cannot find the nsfwjs package.");
  }

  packageDirectory = parent;
}

const packageJson = join(packageDirectory, "package.json");
const installed = JSON.parse(readFileSync(packageJson, "utf8")).version;
if (pinned !== installed) {
  throw new Error(`nsfwjs ${installed} is installed, but package.json pins ${pinned}. Run npm install.`);
}

const source = join(dirname(packageJson), "dist", "models", "mobilenet_v2_mid");
const target = join(root, "public", "models", `nsfwjs-${installed}`, "mobilenet_v2_mid");
const marker = join(target, "model.json");
if (existsSync(marker)) {
  process.exit(0);
}

const model = require(join(source, "model.min.js"));
const manifest = model.weightsManifest ?? [];
mkdirSync(target, { recursive: true });
for (const group of manifest) {
  for (const path of group.paths) {
    const shard = require(join(source, `${path}.min.js`));
    if (typeof shard !== "string") {
      throw new Error(`Unexpected shard format for ${path}.`);
    }

    writeFileSync(join(target, path), Buffer.from(shard, "base64"));
  }
}

writeFileSync(marker, JSON.stringify(model));
console.log(`Staged the NSFWJS MobileNetV2Mid model in ${target}.`);

function IsPackage(Directory) {
  const path = join(Directory, "package.json");
  return existsSync(path) && JSON.parse(readFileSync(path, "utf8")).name === "nsfwjs";
}
