import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const root = new URL("../", import.meta.url);
const read = (file) => fs.readFileSync(new URL(file, root), "utf8");
const fixture = Array.from({ length: 100 }, (_, i) => ({
  id: "fixture-2026-" + (i + 1), rank: i + 1, year: 2026, source: "terpeca",
  title: "Test winner " + (i + 1), city: "Paris", country: "Frankreich", coords: [48.85, 2.35], provider: "Test provider",
}));
fixture[2] = {"id":"fixture-2026-3","rank":3,"year":2026,"source":"terpeca","title":"Magnifico","city":"Laval","country":"Canada","coords":[45.58,-73.76],"provider":"Escaparium (Laval)"};
const app = read("src/app.js").replace(/\}\(\)\);\s*$/, "window.qa = { ui, planningRooms, planningRoomById, isPlanningCatalogSource, renderPlanningView, renderMapView, getMapEntries, filteredPlanningRooms, combineTerpecaRooms };}());");
assert.notEqual(app, read("src/app.js"));
function setup(winners, loadPublished = false) {
  const box = {
    window: { location: { search: "?qa", href: "http://localhost/?qa", pathname: "/", hash: "" },
      history: { replaceState() {} }, T2E_CONFIG: {}, T2E_TERPECA_2026: winners },
    document: { getElementById: () => ({}), addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {} }, console, URLSearchParams, URL, setTimeout, clearTimeout, Intl,
  };
  vm.runInNewContext(read("src/planning-data.js"), box);
  if (loadPublished) vm.runInNewContext(read("src/planning-terpeca-2026.js"), box);
  vm.runInNewContext(app, box);
  return { qa: box.window.qa, published: box.window.T2E_TERPECA_2026 };
}
for (const winners of [[], fixture.slice(0, 99), [...fixture.slice(0, 99), fixture[98]]]) {
  const { qa } = setup(winners);
  assert.equal(qa.isPlanningCatalogSource("terpeca-2026"), false);
  assert.equal(qa.isPlanningCatalogSource("terpeca-all"), false);
  assert.doesNotMatch(qa.renderPlanningView(), /TERPECA 2026/);
  assert.doesNotMatch(qa.renderMapView(), /TERPECA 2026/);
}
const { qa } = setup(fixture);
assert.equal(qa.planningRooms("terpeca").length, 100);
assert.ok(qa.planningRooms("escaperoomers").length > 100);
assert.equal(qa.planningRooms("terpeca-2026").length, 100);
assert.equal(qa.planningRoomById("fixture-2026-1").rank, 1);
for (const html of [qa.renderPlanningView(), qa.renderMapView()]) {
  assert.match(html, /TERPECA 2025 \(100\)/);
  assert.match(html, /TERPECA 2026 \(100\)/);
  assert.match(html, /EscapeRoomers/);
  assert.ok(html.includes("TERPECA (199)"));
}
qa.ui.planningSource = "terpeca-2026";
assert.match(qa.renderPlanningView(), /Test winner 1/);
qa.ui.mapSource = "terpeca-2026";
qa.ui.mapRegion = "all";
qa.ui.mapPlanningStatus = "all";
assert.equal(qa.getMapEntries().length, 100);
assert.ok(qa.getMapEntries().every(({ entry }) => entry.year === 2026));

qa.ui.planningSource = "terpeca-all";
qa.ui.planningStatus = "all";
const combinedRooms = qa.filteredPlanningRooms();
assert.equal(combinedRooms.length, 199);
const matches = combinedRooms.filter((r) => r.title.includes("Magnifico"));
assert.equal(matches.length, 1, "The same room must occur only once");
assert.equal(matches[0].rank, 3, "The 2026 ranking wins");
assert.equal(matches[0].year, 2026);
assert.equal(matches[0].previousTerpecaRank, 1);
assert.deepEqual(Array.from(combinedRooms.filter((r) => r.rank === 94), (r) => [r.year, r.title]), [[2026, "Test winner 94"], [2025, "Cube"]], "Same-number tie uses the newest year first and retains Cube");
const html = qa.renderPlanningView();
assert.match(html, /\(Platz 1 in 2025\)/);
assert.match(html, /The Maze/);
qa.ui.mapSource = "terpeca-all";
assert.equal(qa.getMapEntries().length, 199);
assert.match(qa.renderMapView(), /\(Platz 1 in 2025\)/);
const oneRoom = { id: "old", title: "Cube [The Cube]", rank: 94, year: 2025, city: "Petah Tikva", country: "Israel", provider: "The Maze" };
const wrongProvider = { ...oneRoom, id: "new", title: "Cube", rank: 91, year: 2026, provider: "Other Maze" };
const commonProvider = { ...wrongProvider, title: "Cube", provider: "The Maze" };
assert.equal(qa.combineTerpecaRooms([oneRoom], [wrongProvider]).length, 2, "Titles alone never identify a room");
assert.equal(qa.combineTerpecaRooms([oneRoom], [commonProvider]).length, 1, "A bilingual alternative matches in context");
assert.equal(qa.combineTerpecaRooms([oneRoom, {...oneRoom, id: "old-two", title: "Cube [Le Cube]"}], [commonProvider]).length, 3, "Ambiguous alternatives are preserved");

const published = setup(undefined, true);
if (published.published.length) {
  const ids = new Set(published.published.map((row) => row.id));
  assert.equal(ids.size, 100);
  assert.ok(published.published.every((row, i) => row.rank === i+1 && row.title && row.provider && row.city && row.country));
  assert.equal(published.qa.planningRooms("terpeca-2026").length, 100);
  const actual = published.qa.planningRooms("terpeca-all");
  assert.equal(actual.filter((r) => r.year === 2026).length, 100);
  assert.equal(new Set(actual.map((r) => r.id)).size, actual.length);
  const previous = actual.map((r) => r.year === 2025 ? r.rank : r.previousTerpecaRank).filter(Boolean).sort((a,b) => a-b);
  assert.deepEqual(Array.from(previous), Array.from({length: 100}, (_, i) => i+1));
  assert.match(published.qa.renderMapView(), /TERPECA 2026 \(100\)/);
  const movies = actual.filter((r) => r.provider === "The Push Mystery Rooms" &&
    r.city === "Dudzele" && r.title.startsWith("The Movies Experience"));
  assert.equal(movies.length, 1, "The same Dudzele edition appears once");
  assert.equal(movies[0].rank, 32);
  assert.equal(movies[0].previousTerpecaRank, 23);
  const cube = actual.find((r) => r.title === "Cube" && r.provider === "The Maze");
  assert.equal(cube?.year, 2025);
  assert.equal(cube?.rank, 94);
} else {
  assert.equal(published.qa.isPlanningCatalogSource("terpeca-2026"), false);
}
console.log("TERPECA 2026 checks passed: readiness gate, both selectors, individual and combined views, rank ties, old placements, map, 2025/ER compatibility.");

