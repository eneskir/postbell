export type AppInfo = {
  readonly name: string;
  readonly version: string;
  // Installed from a Store package (`src-tauri/src/packaging.rs`).
  readonly packaged: boolean;
  // Packaged only: the full path of the `postbell.exe` alias that AI apps start.
  readonly mcpPath?: string;
};

export type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: string };

export function parseAppInfo(raw: unknown): ParseResult<AppInfo> {
  if (typeof raw !== "object" || raw === null) return { ok: false, code: "APP_INFO_INVALID" };
  const { name, version, packaged, mcpPath } = raw as Record<string, unknown>;
  if (typeof name !== "string" || name.trim() === "") return { ok: false, code: "APP_INFO_INVALID" };
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version)) {
    return { ok: false, code: "APP_INFO_INVALID" };
  }
  if (typeof packaged !== "boolean") return { ok: false, code: "APP_INFO_INVALID" };
  if (mcpPath === undefined) return { ok: true, value: { name, version, packaged } };
  // A drive path to postbell.exe, with nothing that would break the quoted command or the JSON line built from it.
  if (typeof mcpPath !== "string" || !/^[A-Za-z]:\\[^"\n]*\\postbell\.exe$/.test(mcpPath)) return { ok: false, code: "APP_INFO_INVALID" };
  return { ok: true, value: { name, version, packaged, mcpPath } };
}
