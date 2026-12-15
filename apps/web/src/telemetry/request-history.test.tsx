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

const rec = (
  id: string,
  traceId: string,
  timestamp: number,
  route: string,
  model: string,
  status: RequestRecord["status"],
  cached: boolean,
  latencyMs: number,
  tokens: number,
): RequestRecord => ({ id, traceId, timestamp, route, model, status, cached, latencyMs, tokens });

const RECORDS: RequestRecord[] = [
  rec("1", "tr-a1", 1_000, "/v1/chat/completions", "gpt-4o-mini", "ok", true, 42, 120),
  rec("2", "tr-b2", 2_000, "/api/v1/search", "rag-hybrid", "degraded", false, 310, 0),
  rec("3", "tr-c3", 3_000, "/v1/chat/completions", "claude-haiku", "error", false, 920, 45),
  rec("4", "tr-d4", 4_000, "/v1/chat/completions", "gpt-4o-mini", "ok", false, 540, 380),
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
    expect(screen.getByRole("columnheader", { name: /Latência/ }).getAttribute("aria-sort")).toBe(
      "descending",
    );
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
