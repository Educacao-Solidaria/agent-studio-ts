import type { Meta, StoryObj } from "@storybook/react-vite";
import { FeedbackWidget } from "./feedback-widget.tsx";

const meta = {
  title: "Chat/FeedbackWidget",
  component: FeedbackWidget,
  args: { messageId: "msg-1" },
} satisfies Meta<typeof FeedbackWidget>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Estado inicial sem avaliação. */
export const Default: Story = {};

/** Avaliação positiva selecionada. */
export const Positive: Story = {
  args: { defaultValue: { messageId: "msg-1", rating: "up", updatedAt: 1 } },
};

/** Avaliação negativa com motivo registrado. */
export const Negative: Story = {
  args: {
    defaultValue: {
      messageId: "msg-1",
      rating: "down",
      reason: "Faltou citar a fonte do RAG",
      updatedAt: 1,
    },
  },
};
