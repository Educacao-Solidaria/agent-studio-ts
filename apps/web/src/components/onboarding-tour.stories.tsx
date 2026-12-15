import type { Meta, StoryObj } from "@storybook/react-vite";
import { OnboardingTour } from "./onboarding-tour.tsx";

const meta = {
  title: "Components/OnboardingTour",
  component: OnboardingTour,
  args: { defaultOpen: true, className: "w-[38rem]" },
} satisfies Meta<typeof OnboardingTour>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Tour ativo exibindo o primeiro passo e barra de progresso. */
export const Default: Story = {};

/** Estado recolhido após conclusão, com botão para reiniciar. */
export const Completed: Story = { args: { defaultOpen: false } };
