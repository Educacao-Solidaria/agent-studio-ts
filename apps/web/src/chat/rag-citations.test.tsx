import { screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../../../../src/types/domain.ts";
import { renderWithProviders } from "../test/render.tsx";
import * as rc from "./rag-citations.tsx";
import { StreamingText } from "./streaming-text.tsx";

const CITATIONS: rc.RagCitation[] = JSON.parse(
  '[{"index":1,"chunk_id":"c1","source_uri":"https://user:secret@docs.gov/edital.pdf?token=tok123#p2","score":0.92,"line_start":10,"line_end":18,"excerpt":"Trecho oficial FIES.","reference":"[Fonte: edital.pdf #c1]"},{"index":2,"chunk_id":"c2","source_uri":"docs/manual.md","score":0.042,"excerpt":"Validação na CPSA."}]',
);

function Harness({ text }: { text: string }) {
  const [selected, setSelected] = useState<rc.RagCitation | null>(null);
  return (
    <div>
      <StreamingText text={text} citations={CITATIONS} onCitationClick={setSelected} />
      <rc.RagCitationList citations={CITATIONS} onSelect={setSelected} />
      <rc.RagCitationDialog citation={selected} onClose={() => setSelected(null)} />
    </div>
  );
}

describe("RagCitations", () => {
  it("abre modal ao clicar em [1, 2], exibe trecho sanitizado, score e devolve foco no Esc", async () => {
    const { user } = renderWithProviders(<Harness text="Prazo [1, 2], ignora `[1]` e [99]." />);
    expect(screen.queryByRole("button", { name: /99/ })).toBeNull();
    expect(screen.getByText("[1]", { selector: "code" })).toBeDefined();

    const cite1 = screen.getByRole("button", { name: /^\[1\] Fonte:/ });
    await user.click(cite1);
    const dialog = await screen.findByRole("dialog", { name: /Fonte \[1\]: edital\.pdf/ });
    expect(dialog.textContent).toContain("Relevância: 92%");
    expect(dialog.textContent).toContain("L10–L18");
    expect(dialog.textContent).toContain("Trecho oficial FIES.");
    expect(dialog.textContent).not.toContain("user:secret");
    expect(dialog.textContent).not.toContain("tok123");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(cite1));

    await user.click(screen.getByRole("button", { name: /^\[2\] Fonte:/ }));
    expect(
      (await screen.findByRole("dialog", { name: /Fonte \[2\]: manual\.md/ })).textContent,
    ).toContain("4,2%");
  });

  it("suporta [Fonte: ...], sanitiza XSS em source_uri e extrai citações de tool", async () => {
    const { user } = renderWithProviders(
      <Harness text="Conforme [Fonte: edital.pdf #c1] e [xss](javascript:alert(1))." />,
    );
    expect(screen.queryByRole("link", { name: "xss" })).toBeNull();
    await user.click(
      screen.getAllByRole("button", { name: /\[1\] edital\.pdf/ })[0] as HTMLElement,
    );
    expect(await screen.findByRole("dialog")).toBeDefined();
    expect(rc.sanitizeSourceUri("javascript:alert(1)")).toBe("");
    expect(rc.sanitizeSourceUri("https://u:p@host.test/a.md?api_key=xyz")).toBe(
      "https://host.test/a.md?api_key=[chave removida]",
    );
    expect(rc.formatRelevanceScore(-1)).toEqual({ percent: "—", raw: "—", variant: "neutral" });

    const content =
      '{"results":[{"rank":1,"dense_score":0.88,"chunk":{"id":"chk-1","document_id":"d1","content":"Trecho A","metadata":{"source_uri":"a.md"}}}],"citations":[{"index":1,"chunk_id":"chk-1","document_id":"d1","source_uri":"a.md","score":0.88}]}';
    const msgs: ChatMessage[] = [
      { id: "u1", role: "user", content: "?", timestamp: 1 },
      { id: "t1", role: "tool", toolCallId: "tc1", timestamp: 2, content },
      { id: "a1", role: "assistant", content: "R [1].", timestamp: 3 },
    ];
    expect(rc.citationsForTurn(msgs, 2)[0]?.excerpt).toBe("Trecho A");
    expect(rc.parseCitationsPayload("invalid")).toEqual([]);
  });
});
