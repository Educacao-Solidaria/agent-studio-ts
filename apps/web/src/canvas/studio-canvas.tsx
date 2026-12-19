import {
  type AriaLabelConfig,
  addEdge,
  Background,
  BackgroundVariant,
  type Connection,
  Controls,
  type Edge,
  MiniMap,
  MiniMapNode,
  type MiniMapNodeProps,
  Panel,
  ReactFlow,
  type ReactFlowState,
  useEdgesState,
  useKeyPress,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
  useStore,
  type XYPosition,
} from "@xyflow/react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "../lib/cn.ts";
import { CanvasToolbar } from "./canvas-toolbar.tsx";
import { refusalMessage } from "./connection-rules.ts";
import type { StudioEdge, StudioNode } from "./domain.ts";
import type { DraftStorage } from "./draft-storage.ts";
import {
  edgeAriaLabel,
  FIT_VIEW,
  STATE_COLORS,
  type StudioFlowEdge,
  type StudioFlowNode,
  toFlowEdge,
  toFlowNode,
} from "./flow.ts";
import { FlowEdge } from "./flow-edge.tsx";
import { LazyNodePalette } from "./lazy-dialogs.tsx";
import { NodeDrawer, sameDrawerProps } from "./node-drawer.tsx";
import { NodeErrorActionProvider } from "./node-error.tsx";
import {
  createStatusStore,
  type ExecutionSource,
  StatusProvider,
  useLiveStatus,
} from "./node-status.ts";
import { nodeTypes } from "./node-types.ts";
import {
  EMPTY_LINT_DIAGNOSTICS,
  lintCanvasPipeline,
  type PipelineLintDiagnostic,
  sameLintInput,
} from "./pipeline-linter.ts";
import { duplicateSelection, selectAll } from "./selection.ts";
import { keyHint, SHORTCUTS, useShortcuts } from "./shortcuts.ts";
import {
  expandCanvasSubgraph,
  getSubgraphDefinition,
  groupCanvasSelection,
  refuseSubgraphConnection,
} from "./subgraphs.ts";
import { useFlowAutoSave } from "./use-flow-autosave.ts";
import { useFlowHistory } from "./use-flow-history.ts";

/** Zoom de 10% (um fluxo grande inteiro na tela) a 200% (ler o detalhe de um nó). */
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 2;

// Constantes de módulo: o React Flow compara as props a cada render, e um objeto novo
// reprocessaria a configuração em todo frame de arraste.
/** Toda aresta, inclusive a criada ao conectar portas, é desenhada pela FlowEdge. */
const EDGE_TYPES = { flow: FlowEdge };
const DEFAULT_EDGE = { type: "flow" };
/** Apagar e mover a vista são do React Flow, com as teclas do mapa de atalhos. */
const DELETE_KEYS = [...SHORTCUTS.remove.keys];
const PAN_KEY = SHORTCUTS.pan.keys[0];
/**
 * Textos de acessibilidade em pt-BR (o padrão é inglês). Com o teclado ligado o React Flow lê
 * `keyboardDisabled` (o nome é invertido na biblioteca); `default` só vale com ele desligado.
 */
const ARIA_LABELS: Partial<AriaLabelConfig> = {
  "node.a11yDescription.keyboardDisabled": `Enter ou Espaço seleciona o nó; depois, as setas o movem. Delete remove, ${keyHint("duplicate")} duplica, ${keyHint("undo")} desfaz e Esc cancela a seleção.`,
  "node.a11yDescription.ariaLiveMessage": ({ x, y }) => `Nó movido para x ${x}, y ${y}.`,
  "edge.a11yDescription.default":
    "Enter ou Espaço seleciona a conexão. Delete remove e Esc cancela a seleção.",
  "controls.ariaLabel": "Controles de zoom",
  "controls.zoomIn.ariaLabel": "Aproximar",
  "controls.zoomOut.ariaLabel": "Afastar",
  "controls.fitView.ariaLabel": "Enquadrar o fluxo",
  "minimap.ariaLabel": "Mini-mapa do fluxo",
};

const miniMapColor = (node: StudioFlowNode) => STATE_COLORS[node.data.state];

// O canvas renderiza a cada quadro de arraste (os nós vivem aqui). Barra, paleta e painel não
// dependem da posição dos nós: com props estáveis, o memo os deixa parados durante o arraste.
const Toolbar = memo(CanvasToolbar);
const Palette = memo(LazyNodePalette); // a paleta em si vem sob demanda (lazy-dialogs.tsx)
const Drawer = memo(NodeDrawer, sameDrawerProps);

/** Nó do mini-mapa com a cor da execução ao vivo; antes dela, a do contrato (`miniMapColor`). */
function MiniMapStatusNode(props: MiniMapNodeProps) {
  const live = useLiveStatus(props.id);
  return <MiniMapNode {...props} color={live ? STATE_COLORS[live.state] : props.color} />;
}

/**
 * Visão aérea e zoom. Mini-mapa: arrastar move a vista, a roda aproxima e um clique centraliza
 * ali mantendo o zoom (sem `zoom`, o setCenter do React Flow pularia para o máximo). Os
 * controles reenquadram como a abertura; o botão de travar do React Flow fica de fora.
 */
function CanvasNavigation() {
  const { setCenter, getZoom } = useReactFlow();
  return (
    <>
      <MiniMap
        pannable
        zoomable
        nodeColor={miniMapColor}
        nodeComponent={MiniMapStatusNode}
        onClick={(_, { x, y }) => void setCenter(x, y, { zoom: getZoom() })}
      />
      <Controls showInteractive={false} fitViewOptions={FIT_VIEW} />
    </>
  );
}

export type CanvasFocusRequest = {
  /** Nó a selecionar (`null` limpa a seleção). */
  id: string | null;
  /** Contador monotônico para reaplicar seleção/enquadramento mesmo no mesmo `id`. */
  seq: number;
  /** Quando `true` (padrão), enquadra o nó na área visível do canvas à esquerda do painel. */
  autoFrame?: boolean;
};

/**
 * Enquadra o nó focado pelo tutorial na área visível do canvas (já descontando a largura do
 * NodeDrawer), posicionando o card no terço esquerdo para que o balão flutuante e o painel
 * lateral convivam sem sobreposição em 1280x720 e 1920x1080.
 */
const TourViewportController = memo(function TourViewportController({
  focusRequest,
}: {
  focusRequest?: CanvasFocusRequest;
}) {
  const { getInternalNode, getNode, getZoom, setCenter } = useReactFlow<
    StudioFlowNode,
    StudioFlowEdge
  >();
  const nodesInitialized = useNodesInitialized();
  const lastHandledSeq = useRef(0);

  useEffect(() => {
    if (!nodesInitialized || !focusRequest?.id) return;
    if (focusRequest.seq === lastHandledSeq.current) return;
    lastHandledSeq.current = focusRequest.seq;

    const targetId = focusRequest.id;
    const forceFrame = focusRequest.autoFrame !== false;
    let raf1 = 0;
    let raf2 = 0;
    let cancelled = false;

    const frame = () => {
      if (cancelled) return;
      const flowEl = document.querySelector<HTMLElement>(".react-flow");
      const nodeEl = flowEl
        ? [...flowEl.querySelectorAll<HTMLElement>(".react-flow__node")].find(
            (el) => el.dataset.id === targetId,
          )
        : undefined;
      if (!forceFrame && flowEl && nodeEl) {
        const flowRect = flowEl.getBoundingClientRect();
        const nodeRect = nodeEl.getBoundingClientRect();
        const margin = 24;
        const alreadyVisible =
          nodeRect.width > 0 &&
          nodeRect.height > 0 &&
          nodeRect.left >= flowRect.left + margin &&
          nodeRect.right <= flowRect.right - margin &&
          nodeRect.top >= flowRect.top + margin &&
          nodeRect.bottom <= flowRect.bottom - margin;
        if (alreadyVisible) return;
      }

      const internal = getInternalNode(targetId);
      const node = internal ?? getNode(targetId);
      if (!node) return;

      const pos = internal?.internals.positionAbsolute ?? node.position;
      const width = node.measured?.width ?? 220;
      const height = node.measured?.height ?? 110;
      const cx = pos.x + width / 2;
      const cy = pos.y + height / 2;
      const currentZoom = getZoom();
      const zoom = Math.max(0.88, Math.min(1, currentZoom || 0.95));

      const flowRect = flowEl?.getBoundingClientRect();
      const canvasW = flowRect && flowRect.width > 0 ? flowRect.width : 960;
      const canvasH = flowRect && flowRect.height > 0 ? flowRect.height : 660;
      const desiredX = Math.max(
        (width * zoom) / 2 + 40,
        Math.min(canvasW * 0.28, canvasW / 2 - 120),
      );
      const desiredY = canvasH * 0.44;
      const centerX = cx + (canvasW / 2 - desiredX) / zoom;
      const centerY = cy + (canvasH / 2 - desiredY) / zoom;

      void setCenter(centerX, centerY, { zoom, duration: 220 });
    };

    // Aguarda 2 frames para o NodeDrawer montar e o flex do ReactFlow assentar a nova largura.
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(frame);
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [focusRequest, nodesInitialized, getInternalNode, getNode, getZoom, setCenter]);

  return null;
});

export type StudioCanvasProps = {
  /** Fluxo inicial; depois da montagem o estado é do canvas (mudar a prop não recarrega). */
  initialNodes?: StudioNode[];
  initialEdges?: StudioEdge[];
  /** Transições ao vivo (a `NodeStateMachine` do Luan); sem elas, vale o `state` de cada nó. */
  execution?: ExecutionSource;
  className?: string;
  /** Identificador do rascunho persistido em IndexedDB; omitido em canvases isolados/stories. */
  draftId?: string;
  draftStorage?: DraftStorage;
  autoSaveDelayMs?: number;
  /** Seleção controlada externamente (ex.: tutorial interativo); `undefined` mantém livre. */
  focusedNodeId?: string | null;
  /** Requisição explícita de seleção + auto-enquadramento (preferida pelo tutorial). */
  focusRequest?: CanvasFocusRequest;
  /** Notifica quando o usuário clica ou começa a arrastar um nó diretamente no canvas. */
  onNodeSelect?: (nodeId: string) => void;
};

/** O porquê da recusa enquanto a ligação em arraste está sobre uma porta que não a aceita. */
function refusalNow({ connection, nodes, edges }: ReactFlowState): string {
  if (!connection.inProgress || connection.isValid !== false || !connection.toHandle) return "";
  const { fromHandle, toHandle } = connection;
  if (fromHandle.type === toHandle.type)
    return "Ligue uma saída (direita) a uma entrada (esquerda).";
  const [out, into] =
    fromHandle.type === "source" ? [fromHandle, toHandle] : [toHandle, fromHandle];
  const link = {
    source: out.nodeId,
    sourceHandle: out.id,
    target: into.nodeId,
    targetHandle: into.id,
  };
  const refusal = refuseSubgraphConnection(link, nodes, edges);
  return refusal ? refusalMessage(refusal) : "";
}

/**
 * Aviso do porquê de uma ligação recusada, enquanto o arraste está sobre a porta de destino. O
 * seletor do store devolve o próprio texto: o aviso renderiza quando o texto muda, não a cada
 * movimento do mouse. A região `status` fica sempre na árvore de acessibilidade (vazia, sem
 * tamanho): região que aparece já com o texto, em vez de mudar de texto, muitos leitores de tela
 * não anunciam.
 */
const ConnectionFeedback = memo(function ConnectionFeedback() {
  const message = useStore(refusalNow);
  return (
    <Panel position="top-center">
      <p
        role="status"
        className={cn(
          message && "rounded-md border border-danger bg-surface px-3 py-1.5 text-danger text-sm",
        )}
      >
        {message}
      </p>
    </Panel>
  );
});

/**
 * Canvas infinito do estúdio: pan sem limite (arrastar o fundo ou Espaço + arrastar), zoom
 * por roda, pinça ou controles entre MIN_ZOOM e MAX_ZOOM, e enquadramento inicial de todos os
 * nós. O duplo clique no fundo é da paleta de nós, não do zoom. O estado (posições, medidas,
 * seleção, arestas) fica no React Flow.
 */
export function StudioCanvas({
  initialNodes = [],
  initialEdges = [],
  execution,
  className,
  draftId,
  draftStorage,
  autoSaveDelayMs,
  focusedNodeId,
  focusRequest,
  onNodeSelect,
}: StudioCanvasProps) {
  // Execução fora do estado do React Flow: uma transição renderiza só o nó (e as arestas e o
  // ponto do mini-mapa) dela, nunca o canvas inteiro.
  const [statuses] = useState(createStatusStore);
  useEffect(() => execution?.subscribeDetailed(statuses.apply), [execution, statuses]);
  const [startNodes] = useState(() => initialNodes.map(toFlowNode));
  const [startEdges] = useState(() => initialEdges.map(toFlowEdge));
  const [opening] = useState(() => ({ nodes: startNodes, edges: startEdges }));
  const [nodes, setNodes, onNodesChange] = useNodesState(startNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(startEdges);
  const history = useFlowHistory(nodes, edges, setNodes, setEdges);
  const onRestoreDraft = useCallback(
    (nextNodes: StudioFlowNode[], nextEdges: StudioFlowEdge[]) => {
      setNodes(nextNodes);
      setEdges(nextEdges);
    },
    [setNodes, setEdges],
  );
  const autoSave = useFlowAutoSave({
    draftId,
    storage: draftStorage,
    delayMs: autoSaveDelayMs,
    nodes,
    edges,
    onRestore: onRestoreDraft,
  });
  useShortcuts({
    undo: history.undo,
    redo: history.redo,
    selectAll: () => {
      setNodes(selectAll);
      setEdges(selectAll);
    },
    duplicate: () => {
      const next = duplicateSelection(nodes, edges);
      setNodes(next.nodes);
      setEdges(next.edges);
    },
  });
  // Espaço segurado: arrastar move a vista mesmo sobre um nó (nó arrastável é `nopan`).
  const panning = useKeyPress(PAN_KEY);
  const onConnect = useCallback(
    (connection: Connection) =>
      setEdges((current) =>
        addEdge(
          { ...connection, ariaLabel: edgeAriaLabel(connection.source, connection.target) },
          current,
        ),
      ),
    [setEdges],
  );
  // Recusa no arraste: o React Flow nem chama o onConnect, e a linha e a porta ficam vermelhas.
  // O grafo vem por ref: uma função nova a cada quadro de arraste seria mais uma atualização do
  // store do React Flow (e mais uma rodada de todos os seletores dele) por quadro. Layout effect:
  // a ref já tem o grafo do commit antes de qualquer evento seguinte consultar a função.
  const graph = useRef({ nodes, edges });
  const prevLint = useRef<{
    nodes: StudioFlowNode[];
    edges: StudioFlowEdge[];
    diagnostics: readonly PipelineLintDiagnostic[];
  } | null>(null);
  const lintDiagnostics =
    prevLint.current && sameLintInput(prevLint.current.nodes, prevLint.current.edges, nodes, edges)
      ? prevLint.current.diagnostics
      : lintCanvasPipeline(nodes, edges).diagnostics;
  useLayoutEffect(() => {
    graph.current = { nodes, edges };
    prevLint.current = { nodes, edges, diagnostics: lintDiagnostics };
  });
  const isValidConnection = useCallback(
    (link: Edge | Connection) =>
      refuseSubgraphConnection(link, graph.current.nodes, graph.current.edges) === null,
    [],
  );
  const [groupError, setGroupError] = useState<string | null>(null);
  const handleNodesChange: typeof onNodesChange = useCallback(
    (changes) => {
      if (changes.some((c) => c.type === "select" || c.type === "remove")) setGroupError(null);
      onNodesChange(changes);
    },
    [onNodesChange],
  );
  const applyGraph = useCallback(
    (next: { nodes: typeof nodes; edges: typeof edges }) => {
      setGroupError(null);
      setNodes(next.nodes);
      setEdges(next.edges);
    },
    [setNodes, setEdges],
  );
  const groupSelected = useCallback(() => {
    const { nodes: curNodes, edges: curEdges } = graph.current;
    const count = curNodes.filter((n) => n.type === "custom" && getSubgraphDefinition(n)).length;
    try {
      applyGraph(groupCanvasSelection(curNodes, curEdges, { name: `Subgrafo ${count + 1}` }));
    } catch (err) {
      setGroupError(err instanceof Error ? err.message : "Não foi possível agrupar.");
    }
  }, [applyGraph]);
  const expandModule = useCallback(
    (id: string) => applyGraph(expandCanvasSubgraph(graph.current.nodes, graph.current.edges, id)),
    [applyGraph],
  );
  const selected = nodes.filter((node) => node.selected);
  const editing = selected.length === 1 ? selected[0] : undefined; // um nó por vez
  const editingId = editing?.id;
  const nodeLint = useMemo(() => {
    if (!editingId) return EMPTY_LINT_DIAGNOSTICS;
    const list = lintDiagnostics.filter(
      (d) => d.nodeId === editingId && (d.category !== "missing-config" || d.severity === "error"),
    );
    return list.length > 0 ? list : EMPTY_LINT_DIAGNOSTICS;
  }, [lintDiagnostics, editingId]);
  const selectLintNode = useCallback(
    (id: string) => setNodes((all) => all.map((n) => ({ ...n, selected: n.id === id }))),
    [setNodes],
  );
  const onNodeSelectRef = useRef(onNodeSelect);
  useLayoutEffect(() => {
    onNodeSelectRef.current = onNodeSelect;
  });
  const handleNodeInteract = useCallback(
    (_event: unknown, node: StudioFlowNode) => onNodeSelectRef.current?.(node.id),
    [],
  );

  const effectiveFocusId = focusRequest !== undefined ? focusRequest.id : focusedNodeId;
  useEffect(() => {
    const targetId = focusRequest !== undefined ? focusRequest.id : focusedNodeId;
    if (targetId === undefined) return;
    setNodes((all) => {
      const alreadyMatches =
        targetId === null
          ? all.every((n) => !n.selected)
          : all.every((n) => Boolean(n.selected) === (n.id === targetId));
      if (alreadyMatches) return all;
      return all.map((n) => ({
        ...n,
        selected: targetId !== null && n.id === targetId,
      }));
    });
  }, [focusRequest, focusedNodeId, setNodes]);
  const saveConfig = useCallback(
    (id: string, config: Record<string, unknown>) =>
      setNodes((all) => all.map((n) => (n.id === id ? { ...n, data: { ...n.data, config } } : n))),
    [setNodes],
  );
  const root = useRef<HTMLDivElement>(null);
  // Ponto da tela onde a paleta insere o nó; null = paleta fechada.
  const [insertAt, setInsertAt] = useState<XYPosition | null>(null);
  const openPaletteAtCenter = useCallback(() => {
    const box = root.current?.querySelector(".react-flow")?.getBoundingClientRect();
    setInsertAt(
      box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : { x: 0, y: 0 },
    );
  }, []);
  const closePalette = useCallback(() => setInsertAt(null), []);
  const closeDrawer = useCallback(
    (id: string) => {
      setNodes((current) => current.map((node) => ({ ...node, selected: false })));
      // O foco volta ao nó no canvas: quem fechou pelo teclado continua de onde abriu.
      const elements = root.current?.querySelectorAll<HTMLElement>(".react-flow__node") ?? [];
      [...elements].find((element) => element.dataset.id === id)?.focus();
    },
    [setNodes],
  );

  const resetNodeError = useMemo(
    () => (execution?.transition ? (id: string) => void execution.transition?.(id, "idle") : null),
    [execution],
  );

  return (
    <StatusProvider value={statuses}>
      <NodeErrorActionProvider value={resetNodeError}>
        <div ref={root} className={cn("flex size-full", className)}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={EDGE_TYPES}
            defaultEdgeOptions={DEFAULT_EDGE}
            onNodesChange={handleNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            isValidConnection={isValidConnection}
            minZoom={MIN_ZOOM}
            maxZoom={MAX_ZOOM}
            fitView
            fitViewOptions={FIT_VIEW}
            deleteKeyCode={DELETE_KEYS}
            panActivationKeyCode={PAN_KEY}
            nodesDraggable={!panning}
            zoomOnDoubleClick={false}
            onNodeClick={onNodeSelect ? handleNodeInteract : undefined}
            onNodeDragStart={onNodeSelect ? handleNodeInteract : undefined}
            onDoubleClick={(event) => {
              const onPane = (event.target as Element).classList.contains("react-flow__pane");
              if (onPane) setInsertAt({ x: event.clientX, y: event.clientY });
            }}
            ariaLabelConfig={ARIA_LABELS}
          >
            <Background variant={BackgroundVariant.Dots} gap={16} />
            <CanvasNavigation />
            <TourViewportController focusRequest={focusRequest} />
            <Toolbar
              {...{ onAddNode: openPaletteAtCenter, opening, onGroup: groupSelected, groupError }}
              canGroup={selected.length >= 2}
              lintDiagnostics={lintDiagnostics}
              onSelectLintNode={selectLintNode}
              autoSaveStatus={autoSave.status}
              autoSaveError={autoSave.error}
              {...history}
            />
            <Palette at={insertAt} onClose={closePalette} />
            <ConnectionFeedback />
          </ReactFlow>
          <Drawer
            node={editing}
            onSave={saveConfig}
            onClose={closeDrawer}
            onExpandSubgraph={expandModule}
            lintIssues={nodeLint}
            autoFocusTitle={effectiveFocusId === undefined}
          />
        </div>
      </NodeErrorActionProvider>
    </StatusProvider>
  );
}
