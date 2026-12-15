import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../test/render.tsx";
import {
  filterRequests,
  paginateRequests,
  RequestHistoryTable,
  type RequestRecord,
  sortRequests,
} from "./request-history.tsx";

const RECORDS: RequestRecord[] = [
  {
    id: "1",
    traceId: "tr-a1",
    timestamp: 1_000,
    route: "/v1/chat/completions",
    model: "gpt-4o-mini",
    status: "ok",
    cached: true,
    latencyMs: 42,
    tokens: 120,
  },
  {
    id: "2",
    traceId: "tr-b2",
    timestamp: 2_000,
    route: "/api/v1/search",
    model: "rag-hybrid",
    status: "degraded",
    cached: false,
    latencyMs: 310,
    tokens: 0,
  },
  {
    id: "3",
    traceId: "tr-c3",
    timestamp: 3_000,
    route: "/v1/chat/completions",
    model: "claude-haiku",
    status: "error",
    cached: false,
    latencyMs: 920,
    tokens: 45,
  },
  {
    id: "4",
    traceId: "tr-d4",
    timestamp: 4_000,
    route: "/v1/chat/completions",
    model: "gpt-4o-mini",
    status: "ok",
    cached: false,
    latencyMs: 540,
    tokens: 380,
  },
];

describe("request-history helpers", () => {
  it("filtra, ordena e pagina registros com segurança", () => {
    expect(filterRequests(RECORDS, { status: "error" }).map((r) => r.id)).toEqual(["3"]);
    expect(filterRequests(RECORDS, { cache: "hit" }).map((r) => r.id)).toEqual(["1"]);
    expect(filterRequests(RECORDS, { query: "tr-b2" }).map((r) => r.id)).toEqual(["2"]);
    expect(sortRequests(RECORDS, "latencyMs", "asc").map((r) => r.id)).toEqual([
      "1",
      "2",
      "4",
      "3",
    ]);
    expect(paginateRequests(RECORDS, 2, 2)).toMatchObject({ page: 2, totalPages: 2 });
    expect(paginateRequests(RECORDS, 99, 2).page).toBe(2);
  });
});

describe("RequestHistoryTable", () => {
  it("pagina registros, ordena colunas e aplica filtros combinados", async () => {
    const { user } = renderWithProviders(<RequestHistoryTable records={RECORDS} pageSize={2} />);
    expect(screen.getByText("Página 1 de 2")).toBeDefined();
    expect(screen.getByText("tr-d4")).toBeDefined();
    expect(screen.queryByText("tr-a1")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Próxima" }));
    expect(screen.getByText("Página 2 de 2")).toBeDefined();
    expect(screen.getByText("tr-a1")).toBeDefined();

    await user.click(screen.getByRole("button", { name: "Anterior" }));
    await user.click(screen.getByRole("button", { name: /Latência/ }));
    const latHeader = screen.getByRole("columnheader", { name: /Latência/ });
    expect(latHeader.getAttribute("aria-sort")).toBe("descending");
    expect(
      within(screen.getByRole("table", { name: "Tabela de histórico de requisições" })).getByText(
        "tr-c3",
      ),
    ).toBeDefined();

    await user.selectOptions(screen.getByLabelText("Filtrar por status"), "ok");
    await user.selectOptions(screen.getByLabelText("Filtrar por cache"), "hit");
    expect(screen.getByText("1 registros")).toBeDefined();
    expect(screen.getByText("tr-a1")).toBeDefined();
  });

  it("exibe estado vazio quando não há registros ou correspondências", async () => {
    const { user, rerender } = renderWithProviders(<RequestHistoryTable records={[]} />);
    expect(screen.getByText(/Nenhuma requisição registrada/)).toBeDefined();

    rerender(<RequestHistoryTable records={RECORDS} />);
    await user.type(screen.getByLabelText("Buscar por trace ou rota"), "nao-existe");
    expect(screen.getByText(/Nenhuma requisição corresponde aos filtros/)).toBeDefined();
  });
});
