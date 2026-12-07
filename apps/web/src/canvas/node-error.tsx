import { createContext, useContext, useState } from "react";
import { Icon } from "../components/icons.tsx";
import { Button } from "../components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../components/ui/dialog.tsx";
import { REDACTED, redactor } from "../lib/redact.ts";
import type { NodeType } from "./domain.ts";
import { NODE_LABELS } from "./flow.ts";

const EXTRA_SECRET =
  /([?&](?:api_?key|token|secret|password)=)[^\s&]+|((?:authorization|x-api-key)\s*:\s*)[^\n\r]+/gi;

/** Sanitiza segredos (sk-*, Bearer, headers e query params) antes de exibir ou copiar erros. */
export function redactErrorText(text: string): string {
  const { redact } = redactor();
  return redact(text).replace(EXTRA_SECRET, `$1$2${REDACTED}`);
}

export type NodeErrorDetails = {
  summary: string;
  stack?: string;
  title: string;
  steps: string[];
};

const RULES: Array<{ test: RegExp; title: string; steps: string[] }> = [
  {
    test: /timeout|tempo limite|etimedout|aborted/i,
    title: "Tempo limite de execução excedido",
    steps: [
      "Aumente o campo Tempo limite (timeoutMs) ou reduza maxTokens no painel lateral.",
      "Verifique se o serviço remoto está acessível e respondendo dentro do prazo.",
    ],
  },
  {
    test: /chave|api.?key|401|403|unauthorized|forbidden|credencial/i,
    title: "Falha de autenticação ou credencial",
    steps: [
      "Armazene a chave no Cofre de Chaves e informe apenas a referência em apiKeyRef.",
      "Confirme se o provedor aceita o escopo e se a chave não foi revogada.",
    ],
  },
  {
    test: /429|limite|rate.?limit|quota/i,
    title: "Limite de taxa ou cota atingido",
    steps: [
      "Configure modelos de reserva (fallbackModels) no nó Gateway para contingência.",
      "Aguarde a janela de cota ou reduza o volume de requisições simultâneas.",
    ],
  },
  {
    test: /cole[cç][aã]o|collection|[íi]ndice|vetorial|qdrant|postgres|rag/i,
    title: "Recurso de busca RAG indisponível",
    steps: [
      "Confira o nome em collectionName e se a base foi indexada antes da consulta.",
      "Verifique a saúde do serviço RAG em /health/rag no painel de status.",
    ],
  },
  {
    test: /cache|redis/i,
    title: "Falha ao consultar o cache semântico",
    steps: [
      "Verifique o serviço de cache em /health/cache.",
      "Se precisar isolar o fluxo, habilite 'Ignorar cache (bypass)' no painel lateral.",
    ],
  },
  {
    test: /template|vari[áa]vel|handlebars/i,
    title: "Erro no template ou variável do prompt",
    steps: [
      "Revise as variáveis {{...}} usadas no template e confirme que estão declaradas.",
      "Verifique se as conexões de entrada fornecem os valores esperados.",
    ],
  },
  {
    test: /fidelidade|relev[âa]ncia|nota m[íi]nima|eval|m[ée]trica/i,
    title: "Falha na avaliação de qualidade",
    steps: [
      "Confirme as métricas marcadas e o valor de Nota mínima (minPassScore) no painel.",
      "Inspecione a resposta do nó anterior para checar contexto e aderência.",
    ],
  },
  {
    test: /subgrafo|subgraph|porta/i,
    title: "Erro interno em módulo de subgrafo",
    steps: [
      "Abra o painel lateral e clique em 'Expandir subgrafo' para inspecionar os nós internos.",
      "Valide se todas as portas de entrada e saída do módulo estão conectadas.",
    ],
  },
];

const DEFAULT_STEPS: Record<NodeType, string[]> = {
  gateway: [
    "Verifique o modelo, referência de chave (apiKeyRef) e timeout no painel lateral.",
    "Confira a conectividade com o gateway em /health/gateway.",
  ],
  cache: [
    "Verifique o limiar de similaridade e a saúde do cache em /health/cache.",
    "Ative temporariamente o modo bypass se precisar contornar o cache.",
  ],
  rag: [
    "Confirme collectionName, topK e modo de busca no painel lateral.",
    "Verifique o serviço RAG em /health/rag.",
  ],
  prompt: [
    "Revise o template e as variáveis declaradas no editor do painel lateral.",
    "Confirme se os nós anteriores estão entregando dados válidos.",
  ],
  eval: [
    "Verifique as métricas selecionadas e o formato da resposta recebida.",
    "Ajuste o limiar minPassScore conforme o critério do pipeline.",
  ],
  custom: [
    "Inspecione a configuração e as portas conectadas deste nó no painel lateral.",
    "Se for um subgrafo, expanda-o para depurar cada etapa individualmente.",
  ],
};

/** Analisa mensagem e stack trace com redação de segredos e orientação contextual por nó. */
export function parseNodeError(
  nodeType: NodeType,
  error: string,
  errorStack?: string,
): NodeErrorDetails {
  const safeError = redactErrorText(error.trim());
  const safeStack = errorStack ? redactErrorText(errorStack.trim()) : undefined;
  const lines = safeError
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter(Boolean);
  const summary = lines[0] ?? "Falha na execução do nó";
  const stack = safeStack || (lines.length > 1 ? lines.slice(1).join("\n") : undefined);
  const matchText = `${safeError}\n${stack ?? ""}`.replaceAll(REDACTED, "");
  const matched = RULES.find((r) => r.test.test(matchText));
  return {
    summary,
    ...(stack && { stack }),
    title: matched?.title ?? `Falha em ${NODE_LABELS[nodeType]}`,
    steps: matched?.steps ?? DEFAULT_STEPS[nodeType],
  };
}

const ErrorActionContext = createContext<((nodeId: string) => void) | null>(null);
export const NodeErrorActionProvider = ErrorActionContext.Provider;

export type NodeErrorNoticeProps = {
  nodeId: string;
  nodeType: NodeType;
  error?: string;
  errorStack?: string;
};

/** Resumo de erro no card do nó + modal contextual com stack trace sanitizado e resolução. */
export function NodeErrorNotice({ nodeId, nodeType, error, errorStack }: NodeErrorNoticeProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const resetNode = useContext(ErrorActionContext);
  if (!error) return null;

  const details = parseNodeError(nodeType, error, errorStack);
  const nodeLabel = NODE_LABELS[nodeType];
  const copyDetails = async () => {
    const body = [
      `${nodeLabel} (${nodeId}): ${details.summary}`,
      details.stack ? `\nStack trace:\n${details.stack}` : "",
      `\nComo resolver:\n${details.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}`,
    ]
      .filter(Boolean)
      .join("\n");
    try {
      await navigator.clipboard?.writeText(body);
      setCopied(true);
    } catch {
      /* Clipboard bloqueado não impede leitura manual no modal. */
    }
  };

  return (
    <>
      <p className="mt-1 max-w-56 text-danger text-xs">{details.summary}</p>
      <button
        type="button"
        className="nodrag nopan mt-1 inline-flex items-center gap-1 rounded border border-danger/40 px-1.5 py-0.5 font-medium text-danger text-xs hover:bg-danger/10 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`Ver detalhes do erro em ${nodeLabel}`}
        onClick={(e) => {
          e.stopPropagation();
          setCopied(false);
          setOpen(true);
        }}
      >
        <Icon name="warning" size={12} />
        {details.stack ? "Ver stack e detalhes" : "Ver detalhes"}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="nodrag nopan max-w-xl">
          <DialogTitle className="flex items-center gap-2 text-danger">
            <Icon name="error" size={18} />
            <span>{details.title}</span>
          </DialogTitle>
          <DialogDescription>
            Nó {nodeLabel} ({nodeId})
          </DialogDescription>
          <p className="rounded border border-danger/40 bg-danger/5 p-2.5 text-danger text-sm">
            {details.summary}
          </p>
          <div className="grid gap-1.5">
            <h3 className="font-medium text-sm">Como resolver</h3>
            <ol className="grid list-inside list-decimal gap-1 text-muted-foreground text-sm">
              {details.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
          {details.stack ? (
            <div className="grid gap-1.5">
              <h3 className="font-medium text-sm">Stack trace</h3>
              <pre
                // biome-ignore lint/a11y/noNoninteractiveTabindex: região rolável de stack trace acessível por Tab
                tabIndex={0}
                className="max-h-56 w-full overflow-auto rounded-md bg-muted p-3 font-mono text-xs"
              >
                {details.stack}
              </pre>
            </div>
          ) : (
            <p className="text-muted-foreground text-xs">
              Sem stack trace adicional capturado para esta falha.
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => void copyDetails()}>
              <Icon name="copy" size={14} />
              {copied ? "Copiado" : "Copiar detalhes"}
            </Button>
            {resetNode && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  resetNode(nodeId);
                  setOpen(false);
                }}
              >
                Limpar erro
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
