import { type FormEvent, type ReactNode, useCallback, useId, useState } from "react";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import {
  clearAuthSession,
  readAuthSession,
  type StudioAuthConfig,
  verifyCredentials,
  writeAuthSession,
} from "./auth-gate.ts";

export type LoginGateAuth = {
  enabled: boolean;
  username: string | null;
  logout: () => void;
};

export type LoginGateProps = {
  config: StudioAuthConfig;
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  children: (auth: LoginGateAuth) => ReactNode;
};

const noop = () => {};

export function LoginGate({ config, storage, children }: LoginGateProps) {
  const userId = useId();
  const passwordId = useId();
  const [sessionUser, setSessionUser] = useState<string | null>(() =>
    readAuthSession(config, storage),
  );
  const [username, setUsername] = useState(config.username);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const logout = useCallback(() => {
    clearAuthSession(storage);
    setSessionUser(null);
    setPassword("");
    setError(null);
  }, [storage]);

  if (!config.enabled) {
    return <>{children({ enabled: false, username: null, logout: noop })}</>;
  }

  if (sessionUser) {
    return <>{children({ enabled: true, username: sessionUser, logout })}</>;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const ok = await verifyCredentials(username, password, config);
      if (!ok) {
        setError("Usuário ou senha inválidos.");
        return;
      }
      writeAuthSession(config, storage);
      setSessionUser(config.username);
      setPassword("");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-6 text-foreground">
      <section className="w-full max-w-sm rounded-lg border border-border bg-surface p-6 shadow-sm">
        <header className="mb-6 space-y-1">
          <h1 className="font-semibold text-xl">Agent Studio</h1>
          <p className="text-muted-foreground text-sm">
            Informe suas credenciais para acessar o painel.
          </p>
        </header>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={userId} className="block font-medium text-sm">
              Usuário
            </label>
            <Input
              id={userId}
              name="username"
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={passwordId} className="block font-medium text-sm">
              Senha
            </label>
            <Input
              id={passwordId}
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </div>
          {error ? (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          ) : null}
          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? "Verificando..." : "Entrar"}
          </Button>
        </form>
      </section>
    </main>
  );
}
