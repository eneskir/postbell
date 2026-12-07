import { test } from "node:test";
import assert from "node:assert/strict";
import { moduleLevelReads } from "./check-text-reads.mjs";

const IMPORT = 'import { text, type Message } from "./text.ts";\n';

test("a read outside a function fails at its line, as settings-page.tsx had it", () => {
  assert.deepEqual(moduleLevelReads(`${IMPORT}\nconst t = text.settings;\nexport function Page() {\n  return t.title;\n}\n`), [3]);
  assert.deepEqual(moduleLevelReads(`${IMPORT}const LABELS = [text.a, \`\${text.b}\`];\nexport default text;\n`), [2, 3]);
  assert.deepEqual(moduleLevelReads(`${IMPORT}class A {\n  static label = text.a;\n}\n`), [3]);
});

test("a read inside a function, method or instance field passes", () => {
  const source = `${IMPORT}const label = () => text.a;
function Page({ title = text.b }) {
  const t = text.settings;
  return <p title={title}>{t.x}</p>;
}
const parts = { name: function () { return text.c; }, get value() { return text.d; } };
class A {
  label = text.e;
  read() { return text.f; }
}
`;
  assert.deepEqual(moduleLevelReads(source), []);
});

test("other names called text, property names and types are not reads", () => {
  assert.deepEqual(moduleLevelReads('import { text as words } from "../ui/text.ts";\nconst t = words.a;\n'), [2], "a renamed import is followed");
  assert.deepEqual(moduleLevelReads("const text = { a: 1 };\nconst b = text.a;\n"), [], "not the text module");
  assert.deepEqual(moduleLevelReads(`${IMPORT}const o = { text: 1 };\nconst m = o.text;\ntype T = typeof text;\n`), []);
  assert.deepEqual(moduleLevelReads('import * as words from "./text.ts";\nconst t = words.text.a;\n'), [2], "a namespace import is followed");
});
