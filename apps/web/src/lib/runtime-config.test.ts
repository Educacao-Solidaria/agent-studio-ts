import { describe, expect, it } from "vitest";
import {
  DEFAULT_RUNTIME_CONFIG,
  getRuntimeConfig,
  parseRuntimeConfig,
  renderEnvJs,
  sanitizeRuntimeUrl,
} from "./runtime-config.ts";

describe("sanitizeRuntimeUrl", () => {
  it("aceita caminhos relativos e URLs http/https válidas e rejeita esquemas inseguros", () => {
    expect(sanitizeRuntimeUrl("/v1/chat/completions")).toBe("/v1/chat/completions");
    expect(sanitizeRuntimeUrl("https://gw.edu.br/")).toBe("https://gw.edu.br");
    expect(sanitizeRuntimeUrl("http://127.0.0.1:8080")).toBe("http://127.0.0.1:8080");
    expect(sanitizeRuntimeUrl("")).toBe("");
    expect(sanitizeRuntimeUrl("javascript:alert(1)")).toBeUndefined();
    expect(sanitizeRuntimeUrl("data:text/html,<script>1</script>")).toBeUndefined();
    expect(sanitizeRuntimeUrl("//evil.example.com")).toBeUndefined();
    expect(sanitizeRuntimeUrl("https://user:secret@gw.edu.br")).toBeUndefined();
    expect(sanitizeRuntimeUrl("ftp://files.edu.br")).toBeUndefined();
  });
});

describe("parseRuntimeConfig & getRuntimeConfig", () => {
  it("aplica precedência window > env > defaults e ignora valores inválidos", () => {
    const resolved = parseRuntimeConfig(
      {
        gatewayUrl: "javascript:evil()",
        ragUrl: "https://rag.edu.br/",
        defaultModel: "claude-haiku",
        environment: "staging",
        enableTelemetry: false,
      },
      {
        VITE_GATEWAY_URL: "https://gw.edu.br",
        VITE_RAG_URL: "https://ignored.edu.br",
        VITE_DEFAULT_MODEL: "gpt-4o-mini",
        VITE_ENVIRONMENT: "development",
        VITE_ENABLE_TELEMETRY: "true",
      },
    );
    expect(resolved).toEqual({
      gatewayUrl: "https://gw.edu.br",
      ragUrl: "https://rag.edu.br",
      defaultModel: "claude-haiku",
      environment: "staging",
      enableTelemetry: false,
    });
    expect(parseRuntimeConfig({}, {})).toEqual(DEFAULT_RUNTIME_CONFIG);
  });

  it("lê window.__AGENT_STUDIO_CONFIG__ via getRuntimeConfig e gera env.js seguro", () => {
    window.__AGENT_STUDIO_CONFIG__ = {
      gatewayUrl: "https://api.edu.br",
      defaultModel: "custom/model",
      enableTelemetry: "false",
    };
    expect(getRuntimeConfig()).toMatchObject({
      gatewayUrl: "https://api.edu.br",
      defaultModel: "custom/model",
      enableTelemetry: false,
    });
    delete window.__AGENT_STUDIO_CONFIG__;

    const js = renderEnvJs({ gatewayUrl: "https://api.edu.br", defaultModel: "<script>" });
    expect(js).toContain("window.__AGENT_STUDIO_CONFIG__ =");
    expect(js).toContain("\\u003cscript>");
    expect(js).not.toContain("<script>");
  });
});
