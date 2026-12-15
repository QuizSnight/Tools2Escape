import fs from "node:fs/promises";
import vm from "node:vm";
import { pathToFileURL } from "node:url";

const manifestUrl = new URL("../data/verified-catalog-metadata.json", import.meta.url);
const identity = (value) => String(value || "").normalize("NFKC").trim().toLowerCase();

export function applyVerifiedCatalogMetadata(catalog, manifest) {
  const changes = [];
  for (const group of manifest.groups) {
    for (const [id, title, website] of group.rooms) {
      const url = new URL(website);
      if (url.protocol !== "https:" || url.username || url.password) throw new Error(`Unsafe website for ${id}`);
      const room = catalog[group.source]?.find((entry) => entry.id === id);
      if (!room || identity(room.provider) !== identity(group.provider)
        || identity(room.region) !== identity(group.region) || identity(room.city) !== identity(group.city)
        || identity(room.title) !== identity(title)) continue;
      const before = { website: room.website, duration: room.duration };
      room.website = website;
      if (Number.isInteger(group.duration) && group.duration > 0) room.duration = group.duration;
      if (before.website !== room.website || before.duration !== room.duration) changes.push({ id, before, website: room.website, duration: room.duration });
    }
  }
  return changes;
}

export async function readVerifiedCatalogMetadata() {
  return JSON.parse(await fs.readFile(manifestUrl, "utf8"));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = new URL("../src/planning-data.js", import.meta.url);
  const context = { window: {} };
  vm.runInNewContext(await fs.readFile(file, "utf8"), context);
  const catalog = context.window.T2E_PLANNING_DATA;
  const changes = applyVerifiedCatalogMetadata(catalog, await readVerifiedCatalogMetadata());
  if (process.argv.includes("--apply")) await fs.writeFile(file, "window.T2E_PLANNING_DATA = " + JSON.stringify(catalog, null, 2) + ";\n");
  console.log(JSON.stringify({ applied: process.argv.includes("--apply"), changes }, null, 2));
}
