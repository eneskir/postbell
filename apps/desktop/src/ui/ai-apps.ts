// The commands are the ones each app's own docs give for adding a stdio tool server. They name the alias by its full
// path: some apps look for a bare program name in their working folder first, where any `postbell.exe` could be waiting.
export function aiApps(path: string) {
  return [
    { name: "Claude Code", value: `claude mcp add postbell -- "${path}" --mcp`, terminal: true },
    { name: "Codex", value: `codex mcp add postbell -- "${path}" --mcp`, terminal: true },
    { name: "Claude Desktop", value: `"postbell": ${JSON.stringify({ command: path, args: ["--mcp"] })}`, terminal: false },
  ] as const;
}
