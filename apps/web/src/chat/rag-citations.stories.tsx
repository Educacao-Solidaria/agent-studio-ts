import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import {
  type RagCitation,
  RagCitationDetail,
  RagCitationDialog,
  RagCitationList,
} from "./rag-citations.tsx";
import { StreamingText } from "./streaming-text.tsx";

const SAMPLES: RagCitation[] = [
  {
    index: 1,
    chunk_id: "c-fies-12",
    source_uri: "https://user:secret@portal.mec.gov.br/fies/edital-2026.pdf?token=abc",
    score: 0.94,
    line_start: 14,
    line_end: 22,
    excerpt: "As inscrições permanecem abertas entre os dias 10 e 18 do mês vigente.",
  },
  {
    index: 2,
    chunk_id: "c-fies-29",
    source_uri: "docs/manual-estudante.md",
    score: 0.62,
    excerpt: "O candidato deve validar a documentação na CPSA.",
  },
];

function Showcase() {
  const [selected, setSelected] = useState<RagCitation | null>(null);
  return (
    <div className="grid w-[34rem] gap-3 rounded-lg border border-border bg-surface p-4 text-foreground">
      <StreamingText
        text="Prazo de 10 a 18 [1] e validação na CPSA [2]."
        citations={SAMPLES}
        onCitationClick={setSelected}
      />
      <RagCitationList citations={SAMPLES} onSelect={setSelected} />
      <RagCitationDialog citation={selected} onClose={() => setSelected(null)} />
    </div>
  );
}

const meta = { title: "Chat/RagCitations", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;
export const InlineCitations: StoryObj<typeof meta> = {};
export const DetailCard: StoryObj<typeof meta> = {
  render: () => (
    <div className="w-[32rem] rounded-lg border border-border bg-surface p-5 text-surface-foreground shadow-sm">
      <h3 className="mb-2 font-semibold text-lg">Fonte [1]: edital-2026.pdf</h3>
      <RagCitationDetail citation={SAMPLES[0] as RagCitation} />
    </div>
  ),
};
