// Fails when a file reads the interface text outside a function: such a read runs once, at import, and keeps the
// language of that moment after the language changes. A function called at import is not followed. `npm run check`.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseSync } from "vite";

const FUNCTIONS = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);
const TEXT_MODULE = /(^|\/)text\.ts$/;

// The names the file gives the `text` export of `text.ts`.
function textNames(program) {
  const names = new Set();
  for (const node of program.body) {
    if (node.type !== "ImportDeclaration" || !TEXT_MODULE.test(node.source.value) || node.importKind === "type") continue;
    for (const s of node.specifiers) {
      if (s.type === "ImportSpecifier" && s.importKind !== "type" && (s.imported.name ?? s.imported.value) === "text") names.add(s.local.name);
      if (s.type === "ImportNamespaceSpecifier") names.add(`${s.local.name}.text`);
    }
  }
  return names;
}

export function moduleLevelReads(source, file = "file.tsx") {
  const { program, errors } = parseSync(file, source, { lang: file.endsWith(".tsx") ? "tsx" : "ts" });
  if (errors.length > 0) throw new Error(`${file}: ${errors[0].message}`);
  const names = textNames(program);
  const lines = [];
  const lineOf = (offset) => source.slice(0, offset).split("\n").length;
  const visit = (node, inFunction, skip) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const n of node) visit(n, inFunction, false);
      return;
    }
    if (typeof node.type !== "string") return;
    if (node.type === "ImportDeclaration" || node.type.startsWith("TS")) return;
    if (!inFunction && !skip) {
      if (node.type === "Identifier" && names.has(node.name)) lines.push(lineOf(node.start));
      if (node.type === "MemberExpression" && node.object.type === "Identifier" && !node.computed && names.has(`${node.object.name}.${node.property.name}`)) lines.push(lineOf(node.start));
    }
    const inner = inFunction || FUNCTIONS.has(node.type) || (node.type === "PropertyDefinition" && !node.static);
    for (const [key, child] of Object.entries(node)) {
      if (key === "type" || key === "start" || key === "end") continue;
      // A property name is not a read: `x.text`, `{ text: 1 }`.
      const name = (node.type === "MemberExpression" && key === "property" && !node.computed) || ((node.type === "Property" || node.type === "PropertyDefinition" || node.type === "MethodDefinition") && key === "key" && !node.computed);
      visit(child, inner, name);
    }
  };
  visit(program.body, false, false);
  return [...new Set(lines)];
}

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const ui = join(appDir, "src", "ui");
  const found = walk(ui).flatMap((f) => moduleLevelReads(readFileSync(f, "utf8"), f).map((line) => `${relative(appDir, f).replaceAll("\\", "/")}:${line}`));
  for (const f of found) console.log(`text read outside a function: ${f}`);
  console.log(`text reads: ${found.length} outside a function`);
  process.exit(found.length === 0 ? 0 : 1);
}
