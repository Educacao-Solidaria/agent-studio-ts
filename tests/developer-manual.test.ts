import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const ROOT = resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(resolve(ROOT, rel), "utf8");

test("developer-manual: existe, está linkado no README e cita caminhos reais", () => {
  const readme = read("README.md");
  const manual = read("docs/developer-manual.md");

  assert.match(readme, /docs\/developer-manual\.md/);

  const referencedPaths = [
    "src/types/domain.ts",
    "src/types/nodes.ts",
    "src/types/sse.ts",
    "src/types/telemetry.ts",
    "src/validation/schemas.ts",
    "apps/web/docker/nginx.conf",
    "apps/web/docker/gen-env.sh",
    "apps/web/index.html",
    "apps/web/public/env.js",
    "apps/web/src/lib/runtime-config.ts",
    "apps/web/e2e/a11y.spec.ts",
  ];
  for (const rel of referencedPaths) {
    assert.ok(manual.includes(rel), `manual deve citar ${rel}`);
    assert.ok(existsSync(resolve(ROOT, rel)), `arquivo citado deve existir: ${rel}`);
  }
});

test("developer-manual: variáveis VITE_* e scripts documentados batem com o código", () => {
  const manual = read("docs/developer-manual.md");
  const runtimeCfg = read("apps/web/src/lib/runtime-config.ts");
  const webPkg = JSON.parse(read("apps/web/package.json")) as {
    scripts: Record<string, string>;
  };

  for (const envVar of [
    "VITE_GATEWAY_URL",
    "VITE_RAG_URL",
    "VITE_DEFAULT_MODEL",
    "VITE_ENVIRONMENT",
    "VITE_ENABLE_TELEMETRY",
  ]) {
    assert.ok(manual.includes(envVar), `manual deve documentar ${envVar}`);
    assert.ok(runtimeCfg.includes(envVar), `runtime-config.ts deve ler ${envVar}`);
  }

  for (const script of ["lint", "typecheck", "test", "build", "build-storybook", "test:e2e", "test:visual"]) {
    assert.ok(manual.includes(`pnpm ${script}`), `manual deve documentar pnpm ${script}`);
    assert.ok(script in webPkg.scripts, `apps/web/package.json deve conter script ${script}`);
  }

  const telemetry = read("src/types/telemetry.ts");
  for (const nodeType of ["gateway", "cache", "rag", "prompt", "eval", "custom"]) {
    assert.ok(manual.includes(`\`${nodeType}\``), `manual deve documentar nó ${nodeType}`);
    assert.ok(telemetry.includes(`'${nodeType}'`), `telemetry.ts deve suportar nó ${nodeType}`);
  }
});
