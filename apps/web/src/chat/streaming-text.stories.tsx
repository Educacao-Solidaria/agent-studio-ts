import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useState } from "react";
import { StreamingText } from "./streaming-text.tsx";

const SAMPLE = `A resposta combinou **cache semântico** e busca híbrida no [guia RAG](/docs/rag).

Use \`RRF k=60\` para combinar vetores e BM25 com baixa latência.`;

const CODE_SAMPLE = `${SAMPLE}

\`\`\`ts
export async function search(query: string) {
  return await router.hybridSearch({ query, topK: 5 });
}
\`\`\``;

const CHUNKS = CODE_SAMPLE.split(/(?<=\s)/);

function TypewriterDemo() {
  const [idx, setIdx] = useState(4);
  useEffect(() => {
    const id = setInterval(() => {
      setIdx((n) => (n >= CHUNKS.length ? 4 : n + 1));
    }, 90);
    return () => clearInterval(id);
  }, []);
  const text = CHUNKS.slice(0, idx).join("");
  return (
    <div className="w-[28rem] rounded-md border bg-surface p-4">
      <StreamingText text={text} streaming aria-label="Resposta em streaming" />
    </div>
  );
}

const meta = {
  title: "Chat/StreamingText",
  component: StreamingText,
  args: {
    text: SAMPLE,
    streaming: false,
    className: "w-[28rem] rounded-md border bg-surface p-4",
  },
} satisfies Meta<typeof StreamingText>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Complete: Story = {};
export const WithCodeBlock: Story = { args: { text: CODE_SAMPLE } };
export const LiveTypewriter: Story = { render: () => <TypewriterDemo /> };
