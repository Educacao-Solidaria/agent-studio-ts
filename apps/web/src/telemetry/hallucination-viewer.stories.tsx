import type { Meta, StoryObj } from "@storybook/react-vite";
import { type GroundingSpan, HallucinationViewer } from "./hallucination-viewer.tsx";

const TEXT =
  "O ProUni concede bolsas integrais e parciais com base na nota do Enem. Além disso, o programa garante passagem aérea internacional gratuita aos bolsistas.";

const SPANS: GroundingSpan[] = [
  {
    id: "sp-ok",
    start: 0,
    end: 70,
    supported: true,
    sourceId: "guia-prouni.md#chk-101",
    confidence: 0.94,
  },
  {
    id: "sp-bad",
    start: 71,
    end: 152,
    supported: false,
    reason: "Nenhuma evidência no documento recuperado menciona passagem aérea internacional.",
    confidence: 0.08,
  },
];

const meta = {
  title: "Telemetry/HallucinationViewer",
  component: HallucinationViewer,
  args: { text: TEXT, spans: SPANS, className: "w-[44rem]" },
} satisfies Meta<typeof HallucinationViewer>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Resposta com trecho sem evidência destacado em vermelho e sublinhado ondulado. */
export const Default: Story = {};

/** Resposta 100% embasada nas fontes recuperadas. */
export const AllSupported: Story = {
  args: {
    text: "O ProUni concede bolsas integrais e parciais com base na nota do Enem.",
    spans: SPANS.slice(0, 1),
  },
};

/** Estado vazio sem texto analisado. */
export const Empty: Story = { args: { text: "", spans: [] } };
