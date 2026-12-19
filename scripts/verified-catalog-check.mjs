import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";
import { applyVerifiedCatalogMetadata, readVerifiedCatalogMetadata } from "./verified-catalog-metadata.mjs";

const manifest = await readVerifiedCatalogMetadata();
const context = { window: {} };
vm.runInNewContext(await fs.readFile(new URL("../src/planning-data.js", import.meta.url), "utf8"), context);
const catalog = context.window.T2E_PLANNING_DATA;
assert.equal(catalog.terpecaYear, 2025);
assert.equal(catalog.terpeca.length, 100);
assert.equal(catalog.escaperoomers.length, 919);
assert.equal(new Set([...catalog.terpeca, ...catalog.escaperoomers].map((room) => room.id)).size, 1019);
let verified = 0;
for (const group of manifest.groups) {
  for (const [id, title, website] of group.rooms) {
    const room = catalog[group.source].find((entry) => entry.id === id);
    assert.ok(room, id);
    assert.equal(room.title, title);
    assert.equal(room.website, website);
    assert.ok(room.duration > 0);
    verified++;
  }
}
assert.equal(verified, 44);
assert.equal(applyVerifiedCatalogMetadata(catalog, manifest).length, 0, "Reapplying the batch is idempotent");
const emptyLinks = structuredClone(catalog);
for (const group of manifest.groups) for (const [id] of group.rooms) emptyLinks[group.source].find((room) => room.id === id).website = "";
assert.equal(applyVerifiedCatalogMetadata(emptyLinks, manifest).length, 44, "All evidence records match the full current identity");

const sample = structuredClone(catalog);
const target = sample.escaperoomers.find((room) => room.id === "er-bremen-and-lower-saxony-4-haunted-hotel");
for (const [field, value] of [["provider", "Other operator"], ["region", "Toulouse"], ["city", "Toulouse"], ["title", "Haunted Hotel 2.0"]]) {
  const changed = { ...target, website: "https://unrelated.example/", [field]: value };
  const input = { escaperoomers: [changed], terpeca: [] };
  assert.equal(applyVerifiedCatalogMetadata(input, manifest).length, 0, `Reject wrong ${field}`);
  assert.equal(changed.website, "https://unrelated.example/");
}
const unsafe = structuredClone(manifest);
unsafe.groups[0].rooms[0][2] = "javascript:alert(1)";
assert.throws(() => applyVerifiedCatalogMetadata(sample, unsafe), /Unsafe website/);
assert.equal(catalog.escaperoomers.find((room) => room.id === "er-toulouse-9-night-at-the-manor").website, "", "No cross-city Mysteria match");
assert.equal(catalog.escaperoomers.find((room) => room.id === "er-belgium-14-tokyo-lab").duration, 70, "Conflicting provider time does not overwrite ranking time");
console.log(JSON.stringify({ ok: true, verified, erLinks: catalog.escaperoomers.filter((room) => room.website).length, protected: ["2025 release", "operator", "location", "variant", "duration conflict", "idempotency"] }));
