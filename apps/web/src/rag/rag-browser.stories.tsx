import type { Meta, StoryObj } from "@storybook/react-vite";
import { RagBrowser, type RagSearchResult } from "./rag-browser.tsx";

const RESULTS: RagSearchResult[] = [
  {
    rank: 1,
    rrf_score: 0.912,
    dense_score: 0.88,
    sparse_score: 0.74,
    chunk: {
      id: "chk-101",
      document_id: "doc-prouni",
      content:
        "O ProUni concede bolsas de estudo integrais (100%) e parciais (50%) em instituições privadas.",
      token_count: 19,
      metadata: {
        title: "Guia ProUni 2026",
        source_uri: "upload:guia-prouni.md",
        tenant_id: "enem",
        section: "Elegibilidade",
      },
    },
  },
  {
    rank: 2,
    rrf_score: 0.805,
    dense_score: 0.79,
    sparse_score: 0.62,
    chunk: {
      id: "chk-102",
      document_id: "doc-prouni",
      content:
        "É necessário ter participado do Enem mais recente com média igual ou superior a 450 pontos.",
      token_count: 21,
      metadata: {
        title: "Guia ProUni 2026",
        source_uri: "upload:guia-prouni.md",
        tenant_id: "enem",
        section: "Requisitos",
      },
    },
  },
  {
    rank: 3,
    rrf_score: 0.684,
    dense_score: 0.65,
    sparse_score: 0.59,
    chunk: {
      id: "chk-201",
      document_id: "doc-fies",
      content:
        "O FIES financia a graduação presencial com juros reduzidos conforme a renda familiar per capita.",
      token_count: 18,
      metadata: {
        title: "Manual FIES",
        source_uri: "upload:manual-fies.md",
        tenant_id: "graduacao",
        section: "Financiamento",
      },
    },
  },
];

const meta = {
  title: "RAG/RagBrowser",
  component: RagBrowser,
  args: { results: RESULTS, className: "w-[52rem]" },
} satisfies Meta<typeof RagBrowser>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Documentos agrupados com chunks ranqueados e inspetor de scores. */
export const Default: Story = {};

/** Estado inicial sem resultados recuperados. */
export const Empty: Story = { args: { results: [] } };
