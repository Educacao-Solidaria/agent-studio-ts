import type { Meta, StoryObj } from "@storybook/react-vite";
import { ModelSelector } from "./model-selector.tsx";

const noopLoad = () => Promise.resolve(new Map());

const meta = {
  title: "Chat/ModelSelector",
  component: ModelSelector,
  args: {
    value: "deepseek/deepseek-chat",
    onChange: () => {},
    load: noopLoad,
  },
} satisfies Meta<typeof ModelSelector>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

export const OpenCatalog: Story = {
  decorators: [
    (Story) => <div className="flex min-h-[28rem] w-96 items-start pt-2">{Story()}</div>,
  ],
  args: { defaultOpen: true },
};

export const CustomModel: Story = {
  args: { value: "anthropic/claude-3.5-sonnet" },
};
