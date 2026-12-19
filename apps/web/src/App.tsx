import { parseAuthConfig } from "./auth/auth-gate.ts";
import { LoginGate } from "./auth/login-gate.tsx";
import { sampleEdges, sampleNodes } from "./canvas/sample-flow.ts";
import { StudioCanvas } from "./canvas/studio-canvas.tsx";
import { Button } from "./components/ui/button.tsx";

const readEnv = (key: "VITE_STUDIO_AUTH_USER" | "VITE_STUDIO_AUTH_HASH") => {
  const value: unknown = import.meta.env[key];
  return typeof value === "string" ? value : undefined;
};

const authConfig = parseAuthConfig({
  VITE_STUDIO_AUTH_USER: readEnv("VITE_STUDIO_AUTH_USER"),
  VITE_STUDIO_AUTH_HASH: readEnv("VITE_STUDIO_AUTH_HASH"),
});

export function App() {
  return (
    <LoginGate config={authConfig}>
      {(auth) => (
        <main className="flex h-dvh flex-col">
          <header className="flex items-center justify-between border-b px-gutter py-3">
            <div>
              <h1 className="font-semibold text-lg">Agent Studio</h1>
              <p className="text-muted-foreground text-sm">Canvas visual de agentes e host MCP.</p>
            </div>
            {auth.enabled ? (
              <Button variant="ghost" size="sm" onClick={auth.logout}>
                Sair
              </Button>
            ) : null}
          </header>
          <StudioCanvas
            className="min-h-0 flex-1"
            initialNodes={sampleNodes}
            initialEdges={sampleEdges}
            draftId="studio-default"
          />
        </main>
      )}
    </LoginGate>
  );
}
