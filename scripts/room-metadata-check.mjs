import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const storage = new Map();
const playedSite = "https://provider.example/played?a=1&b=2";
const wishSite = "http://provider.example/wish";
const seed = {
  version: 2,
  members: ["Testperson"],
  played: [
    { id: "played", title: "Testspiel", link: playedSite, duration: 99 },
    { id: "missing", title: "Unbekannt" },
    { id: "invalid", title: "Ungültig", link: "javascript:void(0)", duration: -5 },
  ],
  wishList: [
    { id: "wish", title: "Wunschspiel", link: wishSite, duration: "105", notes: "Dauer: 120 Minuten" },
    { id: "old", title: "Alter Wunsch", notes: "Dauer: 90 Minuten" },
  ],
  trips: [],
  other: [],
  regionPresets: [],
  planningLinks: {},
};
const context = {
  window: {
    location: { search: "?qa", href: "http://localhost/?qa", pathname: "/", hash: "" },
    history: { replaceState() {} },
    T2E_SEED_DATA: seed,
    T2E_CONFIG: {},
  },
  document: { getElementById: () => ({}), addEventListener() {} },
  localStorage: {
    getItem: (key) => storage.get(key) || null,
    setItem: (key, value) => storage.set(key, value),
  },
  console, URLSearchParams, URL, setTimeout, clearTimeout,
};
const code = fs.readFileSync(new URL("../src/app.js", import.meta.url), "utf8").replace(
  /\}\(\)\);\s*$/,
  `window.__metadataTest = {
    normalizeData, roomWebsiteUrl, roomDuration, renderRoomCard, renderWishCard, renderMapRoom,
    renderRoomModal, renderWishModal, roomFieldFromForm, tripPlanCandidateFromSource, durationForWish,
    mergeSharedData,
  };}());`,
);
vm.runInNewContext(code, context);
const {
  normalizeData, roomWebsiteUrl, roomDuration, renderRoomCard, renderWishCard, renderMapRoom,
  renderRoomModal, renderWishModal, roomFieldFromForm, tripPlanCandidateFromSource, durationForWish, mergeSharedData,
} = context.window.__metadataTest;

const normalized = normalizeData(seed);
const [played, missing, invalid] = normalized.played;
const [wish, old] = normalized.wishList;
assert.equal(played.link, playedSite);
assert.equal(played.duration, 99);
assert.equal(wish.link, wishSite);
assert.equal(wish.duration, 105);
assert.equal(invalid.link, "");
assert.equal(invalid.duration, null);
assert.equal(missing.duration, undefined);
assert.equal(old.duration, undefined);

// Missing older fields don't erase stored metadata; explicitly clearing them still works.
const dirty = normalizeData({
  ...seed,
  played: [{ ...seed.played[0], notes: "local edit" }, ...seed.played.slice(1)],
  wishList: [{ ...seed.wishList[0], notes: "local edit" }, ...seed.wishList.slice(1)],
});
const oldRemote = normalizeData({
  ...seed,
  played: [{ id: "played", title: "Testspiel", provider: "remote edit" }, ...seed.played.slice(1)],
  wishList: [{ id: "wish", title: "Wunschspiel", provider: "remote edit", link: wishSite }, ...seed.wishList.slice(1)],
});
assert.equal(mergeSharedData(normalized, oldRemote, dirty).played[0].duration, 99);
assert.equal(mergeSharedData(normalized, oldRemote, dirty).wishList[0].duration, 105);

for (const unsafe of [
  "", "file:///etc/hosts", "javascript:void(0)", "data:text/html,test",
  "//provider.example/test", "https://", "https://example.invalid\\@provider.example",
  "https://user:pass@provider.example", "https://provider.example/\nunsafe",
]) assert.equal(roomWebsiteUrl(unsafe), "", unsafe);
for (const bad of [0, -1, 60.5, "invalid", " ", Infinity]) assert.equal(roomDuration(bad), null);
assert.equal(roomWebsiteUrl(playedSite), playedSite);
assert.equal(roomDuration("99"), 99);

for (const markup of [renderRoomCard(played), renderMapRoom({ type: "played", entry: played })]) {
  assert.match(markup, /Spieldauer: 99 Min\./);
  assert.match(markup, /href="https:\/\/provider\.example\/played\?a=1&amp;b=2"/);
  assert.match(markup, /rel="noopener noreferrer"/);
}
for (const markup of [renderWishCard({ ...wish, notes: "Buchung prüfen" }), renderMapRoom({ type: "wish", entry: wish })]) {
  assert.match(markup, /Spieldauer: 105 Min\./);
  assert.match(markup, /href="http:\/\/provider\.example\/wish"/);
}
for (const notes of ["Dauer: 105 Minuten", "Dauer: 120 Minuten", "Rangliste · Platz 5 · 90 Min.", "etwa 1,5 Stunden", "60–90 min"]) {
  const markup = renderWishCard({ ...wish, notes });
  assert.doesNotMatch(markup, /Spieldauer:/);
  assert.ok(markup.includes(notes));
}
assert.doesNotMatch(renderWishCard(old), /Spieldauer offen/);
assert.match(renderWishCard(old), /Dauer: 90 Minuten/);
for (const markup of [renderRoomCard(missing), renderRoomCard(invalid), renderWishCard({ ...old, notes: "" })]) {
  assert.match(markup, /Spieldauer offen/);
  assert.doesNotMatch(markup, /href=|javascript:/);
}
assert.match(renderRoomModal(played), /name="duration" type="number" value="99"/);
assert.match(renderRoomModal(played), /name="link" type="url" value="https:/);
assert.match(renderWishModal(wish), /name="duration" type="number" value="105"/);
assert.match(renderWishModal(wish), /name="link" type="url" value="http:/);

assert.equal(roomFieldFromForm(new Map([["duration", "99"]]), "duration", played, { ...played, duration: 110 }, roomDuration), 110);
assert.equal(roomFieldFromForm(new Map([["duration", ""]]), "duration", played, played, roomDuration), null);
assert.equal(roomFieldFromForm(new Map([["link", playedSite]]), "link", played, { ...played, link: wishSite }, roomWebsiteUrl), wishSite);
assert.equal(roomFieldFromForm(new Map([["link", ""]]), "link", played, played, roomWebsiteUrl), "");

assert.equal(durationForWish(wish), 105, "Explicit gameplay duration must beat the legacy note");
assert.equal(durationForWish(old), 90, "Legacy trip fallback still works");
assert.equal(tripPlanCandidateFromSource("upnext", "wish").duration, 105);
assert.equal(tripPlanCandidateFromSource("upnext", "wish").link, wishSite);
assert.equal(tripPlanCandidateFromSource("upnext", "old").duration, 90);
console.log("Played and Up Next room metadata, link validation, editing and trip fallback verified.");
