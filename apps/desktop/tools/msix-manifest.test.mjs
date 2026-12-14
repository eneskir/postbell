import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fillManifest, IDENTITY, msixVersion, publisherDisplayName } from "./msix-manifest.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("an npm version becomes a four-part package version ending in 0", () => {
  assert.equal(msixVersion("0.2.0"), "0.2.0.0");
  assert.equal(msixVersion("1.12.3"), "1.12.3.0");
});

test("a prerelease or out-of-range version is refused", () => {
  for (const v of ["0.2.0-beta.1", "0.2", "1.2.3.4", "70000.0.0", ""]) assert.throws(() => msixVersion(v), undefined, v);
});

test("the template fills with the identity and leaves no placeholder", () => {
  const xml = fillManifest(read("../msix/AppxManifest.template.xml"), { ...IDENTITY, version: "0.2.0.0", publisherDisplayName: "Firstname Lastname" });
  assert.doesNotMatch(xml, /\{\{/);
  assert.match(xml, /<Identity Name="EnesKr\.Postbell" Publisher="CN=CF3D041F-50DF-49BF-9654-40FAAB25D531" Version="0\.2\.0\.0"/);
  assert.match(xml, /<PublisherDisplayName>Firstname Lastname<\/PublisherDisplayName>/);
});

test("the startup task is the one the shell asks Windows for", () => {
  const id = /TASK_ID: &str = "([^"]+)"/.exec(read("../src-tauri/src/autostart.rs"))?.[1];
  assert.ok(id);
  assert.match(read("../msix/AppxManifest.template.xml"), new RegExp(`TaskId="${id}"`));
});

test("the publisher's display name comes from tauri.conf.json", () => {
  assert.ok(publisherDisplayName(JSON.parse(read("../src-tauri/tauri.conf.json"))));
  assert.throws(() => publisherDisplayName({ bundle: {} }), /bundle\.publisher/);
});

test("a missing value or a value with markup is caught", () => {
  assert.throws(() => fillManifest("{{name}} {{other}}", { name: "x" }), /other/);
  assert.equal(fillManifest('<a b="{{v}}"/>', { v: 'x"&<' }), '<a b="x&quot;&amp;&lt;"/>');
});
