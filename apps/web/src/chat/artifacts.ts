import type { ChatMessage } from "../../../../src/types/domain.ts";
import { splitFences } from "./fences.ts";

export type ChatArtifact = {
  id: string;
  filename: string;
  lang: string;
  ext: string;
  code: string;
  lineCount: number;
  messageId: string;
  blockIndex: number;
  source: "assistant" | "user";
  mimeType: string;
};

type LangMeta = { ext: string; base: string; mime: string; canonical: string };

const LANG_META: Record<string, LangMeta> = {
  ts: { ext: "ts", base: "codigo", mime: "text/typescript;charset=utf-8", canonical: "ts" },
  typescript: { ext: "ts", base: "codigo", mime: "text/typescript;charset=utf-8", canonical: "ts" },
  mts: { ext: "mts", base: "modulo", mime: "text/typescript;charset=utf-8", canonical: "ts" },
  cts: { ext: "cts", base: "modulo", mime: "text/typescript;charset=utf-8", canonical: "ts" },
  tsx: { ext: "tsx", base: "componente", mime: "text/typescript;charset=utf-8", canonical: "tsx" },
  js: { ext: "js", base: "script", mime: "text/javascript;charset=utf-8", canonical: "js" },
  javascript: { ext: "js", base: "script", mime: "text/javascript;charset=utf-8", canonical: "js" },
  mjs: { ext: "mjs", base: "script", mime: "text/javascript;charset=utf-8", canonical: "js" },
  cjs: { ext: "cjs", base: "script", mime: "text/javascript;charset=utf-8", canonical: "js" },
  jsx: { ext: "jsx", base: "componente", mime: "text/javascript;charset=utf-8", canonical: "jsx" },
  py: { ext: "py", base: "script", mime: "text/x-python;charset=utf-8", canonical: "py" },
  python: { ext: "py", base: "script", mime: "text/x-python;charset=utf-8", canonical: "py" },
  go: { ext: "go", base: "main", mime: "text/x-go;charset=utf-8", canonical: "go" },
  golang: { ext: "go", base: "main", mime: "text/x-go;charset=utf-8", canonical: "go" },
  rs: { ext: "rs", base: "lib", mime: "text/rust;charset=utf-8", canonical: "rs" },
  rust: { ext: "rs", base: "lib", mime: "text/rust;charset=utf-8", canonical: "rs" },
  json: { ext: "json", base: "dados", mime: "application/json;charset=utf-8", canonical: "json" },
  jsonc: { ext: "json", base: "dados", mime: "application/json;charset=utf-8", canonical: "json" },
  sql: { ext: "sql", base: "consulta", mime: "text/sql;charset=utf-8", canonical: "sql" },
  yaml: { ext: "yml", base: "config", mime: "text/yaml;charset=utf-8", canonical: "yaml" },
  yml: { ext: "yml", base: "config", mime: "text/yaml;charset=utf-8", canonical: "yaml" },
  sh: { ext: "sh", base: "comando", mime: "text/x-shellscript;charset=utf-8", canonical: "sh" },
  bash: { ext: "sh", base: "comando", mime: "text/x-shellscript;charset=utf-8", canonical: "sh" },
  shell: { ext: "sh", base: "comando", mime: "text/x-shellscript;charset=utf-8", canonical: "sh" },
  zsh: { ext: "sh", base: "comando", mime: "text/x-shellscript;charset=utf-8", canonical: "sh" },
  html: { ext: "html", base: "pagina", mime: "text/html;charset=utf-8", canonical: "html" },
  css: { ext: "css", base: "estilo", mime: "text/css;charset=utf-8", canonical: "css" },
  md: { ext: "md", base: "documento", mime: "text/markdown;charset=utf-8", canonical: "md" },
  markdown: { ext: "md", base: "documento", mime: "text/markdown;charset=utf-8", canonical: "md" },
};

const DEFAULT_META: LangMeta = {
  ext: "txt",
  base: "arquivo",
  mime: "text/plain;charset=utf-8",
  canonical: "txt",
};

const OPEN_FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FILE_TOKEN = /^[\w./-]+\.[a-z0-9]{1,8}$/i;
const COMMENT_FILE = /^(?:\/\/|#|\/\*|--)\s*([\w./-]+\.[a-z0-9]{1,8})(?:\s*\*\/)?\s*$/i;
const ATTR_FILE = /(?:title|file|filename)=["']?([\w./-]+\.[a-z0-9]{1,8})["']?/i;
const STRONG_CODE_CUE =
  /(?:^|\n)\s*(?:function|const|let|var|interface|type|class|export|import|def|package|func|fn|switch|return)\b|=>\s*\{|\{\s*\n[\s\S]*;\s*\n/;

function safeBaseName(raw: string): string | undefined {
  const cleaned = raw.trim().replaceAll("\\", "/").split("/").pop()?.trim();
  if (!cleaned || !FILE_TOKEN.test(cleaned)) return undefined;
  return cleaned;
}

function metaForLang(lang: string): LangMeta {
  return LANG_META[lang.toLowerCase().trim()] ?? DEFAULT_META;
}

function extractInfoStrings(markdown: string): string[] {
  const infos: string[] = [];
  const lines = markdown.split(/\r?\n/);
  let openFence: string | null = null;
  for (const line of lines) {
    if (!openFence) {
      const match = OPEN_FENCE.exec(line);
      if (!match) continue;
      const fence = match[1] ?? "";
      const info = match[2] ?? "";
      if (fence[0] === "`" && info.includes("`")) continue;
      openFence = fence;
      infos.push(info.trim());
    } else if (/^ {0,3}(`+|~+)[ \t]*$/.test(line)) {
      const trimmed = line.trim();
      if (trimmed[0] === openFence[0] && trimmed.length >= openFence.length) {
        openFence = null;
      }
    }
  }
  return infos;
}

function filenameFromInfo(info: string): string | undefined {
  const attr = ATTR_FILE.exec(info);
  if (attr?.[1]) return safeBaseName(attr[1]);
  const tokens = info.split(/\s+/).slice(1);
  for (const token of tokens) {
    const clean = token.replace(/^["'`]|["'`]$/g, "");
    const candidate = safeBaseName(clean);
    if (candidate) return candidate;
  }
  return undefined;
}

function filenameFromFirstLine(code: string): string | undefined {
  const first = code.split(/\r?\n/, 1)[0]?.trim() ?? "";
  const match = COMMENT_FILE.exec(first);
  return match?.[1] ? safeBaseName(match[1]) : undefined;
}

function guessRawCodeLang(text: string): string {
  if (/(?:^|\n)\s*(?:interface|type)\s+\w+|:\s*(?:string|number|boolean|unknown)\b/.test(text)) {
    return "ts";
  }
  if (/(?:^|\n)\s*def\s+\w+\s*\(/.test(text)) return "py";
  if (/(?:^|\n)\s*package\s+\w+|func\s+\w+\s*\(/.test(text)) return "go";
  if (/(?:^|\n)\s*SELECT\b[\s\S]+\bFROM\b/i.test(text)) return "sql";
  if (/(?:^|\n)\s*<\/?[a-z][\w-]*[\s>]/i.test(text)) return "html";
  return "js";
}

function dedupeFilename(rawName: string, seen: Map<string, number>): string {
  const count = (seen.get(rawName) ?? 0) + 1;
  seen.set(rawName, count);
  if (count === 1) return rawName;
  const dot = rawName.lastIndexOf(".");
  if (dot <= 0) return `${rawName}-${count}`;
  return `${rawName.slice(0, dot)}-${count}${rawName.slice(dot)}`;
}

/** Detecta quando o usuário colou código puro no chat sem cercas Markdown (```). */
export function looksLikeRawCode(text: string): boolean {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 4) return false;
  if (STRONG_CODE_CUE.test(text)) return true;
  const braces = (text.match(/[{}]/g) ?? []).length;
  const semis = (text.match(/;/g) ?? []).length;
  return braces >= 2 && semis >= 2;
}

/** Extrai blocos de código e arquivos gerados ou enviados na conversa para o visualizador lateral. */
export function extractArtifacts(messages: readonly ChatMessage[]): ChatArtifact[] {
  const artifacts: ChatArtifact[] = [];
  const seenNames = new Map<string, number>();
  const langCounts = new Map<string, number>();
  let userRawCount = 0;

  for (const msg of messages) {
    if (msg.role !== "assistant" && msg.role !== "user") continue;
    const segments = splitFences(msg.content);
    const infos = extractInfoStrings(msg.content);
    let blockIndex = 0;

    for (const seg of segments) {
      if (seg.kind !== "code") continue;
      const idx = blockIndex++;
      if (!seg.code.trim()) continue;
      const info = infos[idx] ?? seg.lang;
      const meta = metaForLang(seg.lang);
      const inferred = filenameFromInfo(info) ?? filenameFromFirstLine(seg.code);
      let rawName = inferred;
      if (!rawName) {
        const next = (langCounts.get(meta.canonical) ?? 0) + 1;
        langCounts.set(meta.canonical, next);
        rawName = `${meta.base}-${next}.${meta.ext}`;
      }
      const filename = dedupeFilename(rawName, seenNames);
      const ext = filename.includes(".") ? (filename.split(".").pop() ?? meta.ext) : meta.ext;
      const lineCount = seg.code.split(/\r?\n/).length;

      artifacts.push({
        id: `${msg.id}-code-${idx}`,
        filename,
        lang: meta.canonical,
        ext: ext.toLowerCase(),
        code: seg.code,
        lineCount,
        messageId: msg.id,
        blockIndex: idx,
        source: msg.role,
        mimeType: meta.mime,
      });
    }

    if (blockIndex === 0 && msg.role === "user" && looksLikeRawCode(msg.content)) {
      const guessedLang = guessRawCodeLang(msg.content);
      const meta = metaForLang(guessedLang);
      const trimmed = msg.content.trim();
      const inferred = filenameFromFirstLine(trimmed);
      userRawCount++;
      const rawName = inferred ?? `codigo-enviado-${userRawCount}.${meta.ext}`;
      const filename = dedupeFilename(rawName, seenNames);
      artifacts.push({
        id: `${msg.id}-code-0`,
        filename,
        lang: meta.canonical,
        ext: meta.ext,
        code: trimmed,
        lineCount: trimmed.split(/\r?\n/).length,
        messageId: msg.id,
        blockIndex: 0,
        source: "user",
        mimeType: meta.mime,
      });
    }
  }

  return artifacts;
}
