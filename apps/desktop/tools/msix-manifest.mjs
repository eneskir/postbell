// The package's identity and the manifest filled from it; tools/msix.mjs builds the package with them.

// Partner Center > Product identity for Postbell (9MTRTMZ1T01V); the Store rejects a package whose identity differs.
export const IDENTITY = {
  name: "EnesKr.Postbell",
  publisher: "CN=CF3D041F-50DF-49BF-9654-40FAAB25D531",
};

// The Store shows the publisher's display name; it is the exe's publisher in tauri.conf.json.
export function publisherDisplayName(tauriConf) {
  const name = tauriConf?.bundle?.publisher;
  if (typeof name !== "string" || !name) throw new Error("tauri.conf.json has no bundle.publisher");
  return name;
}

// Package versions have four numbers and the Store requires the last to be 0; npm's "0.2.0" becomes "0.2.0.0".
export function msixVersion(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!m) throw new Error(`the package version must be major.minor.patch, not ${JSON.stringify(version)}`);
  if (m.slice(1).some((n) => Number(n) > 65535)) throw new Error(`each part of ${version} must be at most 65535`);
  return `${m[1]}.${m[2]}.${m[3]}.0`;
}

const escapeXml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function fillManifest(template, values) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error(`the manifest asks for ${key}, which has no value`);
    return escapeXml(values[key]);
  });
}
