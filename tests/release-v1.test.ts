import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const ROOT = resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(resolve(ROOT, rel), "utf8");

test("release v1.0.0: versões, CHANGELOG, release notes e link no README estão consistentes", () => {
  const rootPkg = JSON.parse(read("package.json")) as { version: string };
  const webPkg = JSON.parse(read("apps/web/package.json")) as { version: string };
  assert.equal(rootPkg.version, "1.0.0");
  assert.equal(webPkg.version, "1.0.0");

  const changelog = read("CHANGELOG.md");
  assert.match(changelog, /^## \[1\.0\.0\]/m);

  const notes = read("docs/releases/v1.0.0.md");
  for (const term of [
    "v1.0.0",
    "400 PRs",
    "flow-gateway-go",
    "semantic-cache-rs",
    "brain-router-py",
    "agent-studio-ts",
  ]) {
    assert.ok(notes.includes(term), `release notes deve mencionar ${term}`);
  }

  const readme = read("README.md");
  assert.match(readme, /docs\/releases\/v1\.0\.0\.md/);
});

test("release v1.0.0: CHANGELOG cobre todas as 5 fases e release notes referencia os guias", () => {
  const changelog = read("CHANGELOG.md");
  for (const fase of ["Fase 1", "Fase 2", "Fase 3", "Fase 4", "Fase 5"]) {
    assert.ok(changelog.includes(fase), `CHANGELOG.md deve cobrir ${fase}`);
  }
  const notes = read("docs/releases/v1.0.0.md");
  assert.ok(notes.includes("../developer-manual.md"));
  assert.ok(notes.includes("../design-system.md"));
});
