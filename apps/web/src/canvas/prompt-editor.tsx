import { type UIEvent, useRef } from "react";
import { Badge } from "../components/ui/badge.tsx";
import { Button } from "../components/ui/button.tsx";
import { extractVariables, tokenizeTemplate } from "./prompt-template.ts";

export type PromptTemplateEditorProps = {
  id: string;
  value: string;
  required?: boolean;
  onChange: (value: string) => void;
  onSyncVariables?: (variables: string[]) => void;
};

/**
 * Editor de template com destaque visual inline para variáveis `{{variavel}}`.
 * O fundo (`aria-hidden`) pinta apenas o realce atrás de cada marcador enquanto o `<textarea>`
 * mantém o texto em alto contraste, seleção, foco, validação nativa e `Ctrl+Z`.
 */
export function PromptTemplateEditor({
  id,
  value,
  required,
  onChange,
  onSyncVariables,
}: PromptTemplateEditorProps) {
  const backdrop = useRef<HTMLDivElement>(null);
  const tokens = tokenizeTemplate(value);
  const detected = extractVariables(value);

  const syncScroll = (event: UIEvent<HTMLTextAreaElement>) => {
    if (!backdrop.current) return;
    backdrop.current.scrollTop = event.currentTarget.scrollTop;
    backdrop.current.scrollLeft = event.currentTarget.scrollLeft;
  };

  return (
    <div className="grid gap-1.5">
      <div className="relative overflow-hidden rounded-md border border-input bg-surface focus-within:ring-2 focus-within:ring-ring">
        <div
          ref={backdrop}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words px-3 py-2 font-mono text-sm text-transparent leading-5"
        >
          {tokens.map((token) =>
            token.kind === "variable" ? (
              <mark key={token.offset} className="rounded-xs bg-accent text-transparent">
                {token.raw}
              </mark>
            ) : (
              <span key={token.offset}>{token.value}</span>
            ),
          )}
          {value.endsWith("\n") ? " " : null}
        </div>
        <textarea
          id={id}
          rows={4}
          required={required}
          value={value}
          placeholder="Escreva o prompt usando {{variavel}}…"
          onScroll={syncScroll}
          onChange={(event) => onChange(event.target.value)}
          className="relative z-10 block min-h-24 w-full resize-y bg-transparent px-3 py-2 font-mono text-sm text-surface-foreground leading-5 placeholder:text-muted-foreground focus-visible:outline-hidden aria-invalid:border-danger"
        />
      </div>
      <div className="flex flex-wrap items-center gap-1 text-xs">
        {detected.length > 0 ? (
          <>
            <span className="text-muted-foreground">Detectadas:</span>
            {detected.map((name) => (
              <Badge key={name} variant="neutral" className="font-mono text-[11px]">
                {`{{${name}}}`}
              </Badge>
            ))}
            {onSyncVariables && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="ml-auto h-6 px-2 text-xs"
                onClick={() => onSyncVariables(detected)}
              >
                Sincronizar
              </Button>
            )}
          </>
        ) : (
          <span className="text-muted-foreground">Use {"{{variavel}}"} para campos dinâmicos.</span>
        )}
      </div>
    </div>
  );
}
