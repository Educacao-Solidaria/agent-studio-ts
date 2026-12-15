import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const ROOT = resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(resolve(ROOT, rel), "utf8");

test("design-system: doc existe, está linkado no README e tokens batem com globals.css", () => {
  const readme = read("README.md");
  const doc = read("docs/design-system.md");
  const css = read("apps/web/src/styles/globals.css");

  assert.match(readme, /docs\/design-system\.md/);

  const tokens = [
    "--background",
    "--foreground",
    "--surface",
    "--surface-foreground",
    "--muted",
    "--muted-foreground",
    "--primary",
    "--primary-foreground",
    "--accent",
    "--accent-foreground",
    "--success",
    "--success-foreground",
    "--warning",
    "--warning-foreground",
    "--danger",
    "--danger-foreground",
    "--border",
    "--input",
    "--ring",
  ];
  for (const tok of tokens) {
    assert.ok(doc.includes(tok), `design-system.md deve documentar ${tok}`);
    assert.ok(css.includes(`${tok}:`), `globals.css deve definir ${tok}`);
  }
});

test("design-system: todos os componentes UI e de domínio citados existem", () => {
  const doc = read("docs/design-system.md");
  const files = [
    "apps/web/src/components/ui/badge.tsx",
    "apps/web/src/components/ui/button.tsx",
    "apps/web/src/components/ui/input.tsx",
    "apps/web/src/components/ui/textarea.tsx",
    "apps/web/src/components/ui/dialog.tsx",
    "apps/web/src/components/ui/dropdown-menu.tsx",
    "apps/web/src/components/ui/tooltip.tsx",
    "apps/web/src/components/onboarding-tour.tsx",
    "apps/web/src/chat/chat-panel.tsx",
    "apps/web/src/chat/stream-metrics.tsx",
    "apps/web/src/chat/feedback-widget.tsx",
    "apps/web/src/rag/rag-browser.tsx",
    "apps/web/src/credentials/env-manager.tsx",
    "apps/web/src/telemetry/trace-waterfall.tsx",
    "apps/web/src/telemetry/eval-radar.tsx",
    "apps/web/src/telemetry/hallucination-viewer.tsx",
    "apps/web/src/telemetry/request-history.tsx",
    "apps/web/src/telemetry/response-diff.tsx",
    "apps/web/src/telemetry/quality-alerts.tsx",
    "apps/web/src/telemetry/executive-dashboard.tsx",
  ];
  for (const rel of files) {
    const base = rel.split("/").pop() ?? rel;
    assert.ok(doc.includes(base), `design-system.md deve citar ${base}`);
    assert.ok(existsSync(resolve(ROOT, rel)), `arquivo deve existir: ${rel}`);
  }
});
