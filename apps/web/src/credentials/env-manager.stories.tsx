import type { Meta, StoryObj } from "@storybook/react-vite";
import { EnvManager, type EnvVar } from "./env-manager.tsx";

const ENTRIES: EnvVar[] = [
  { key: "GATEWAY_URL", value: "http://127.0.0.1:8080", secret: false },
  { key: "CACHE_TTL_SECONDS", value: "3600", secret: false },
  { key: "OPENROUTER_API_KEY", value: "sk-or-v1-0123456789abcdefghijkl", secret: true },
  { key: "POSTGRES_PASSWORD", value: "pg-secret-dev", secret: true },
];

const meta = {
  title: "Credentials/EnvManager",
  component: EnvManager,
  args: { initialEntries: ENTRIES, className: "w-[44rem]" },
} satisfies Meta<typeof EnvManager>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Lista com variáveis comuns e segredos mascarados. */
export const Default: Story = {};

/** Estado inicial sem variáveis cadastradas. */
export const Empty: Story = { args: { initialEntries: [] } };

/** Painel de importação `.env` aberto. */
export const ImportOpen: Story = { args: { defaultImportOpen: true } };
