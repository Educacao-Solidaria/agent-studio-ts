import { NodeStateMachine } from '../state/stateMachine.ts';
import type { NodeType, StudioEdge, StudioNode } from '../types/domain.ts';
import {
  aggregateTraceMetrics,
  type CacheMetrics,
  type CostMetrics,
  createExecutionSpan,
  type NodeExecutionSpan,
  type PipelineExecutionTrace,
  PipelineExecutionTraceSchema,
  type TokenMetrics,
} from '../types/telemetry.ts';
import { ExecutionGraph } from './executionGraph.ts';

export type GraphEngineErrorCode = 'INVALID_GRAPH' | 'MISSING_EXECUTOR' | 'EXECUTION_ABORTED' | 'NODE_FAILED';

export class GraphEngineError extends Error {
  public readonly code: GraphEngineErrorCode;
  public readonly nodeId?: string;
  public readonly details?: string[];
  constructor(code: GraphEngineErrorCode, message: string, options?: { nodeId?: string; details?: string[]; cause?: unknown }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'GraphEngineError';
    this.code = code;
    this.nodeId = options?.nodeId;
    this.details = options?.details;
  }
}

export interface ExecutionPlan {
  nodesById: ReadonlyMap<string, StudioNode>;
  order: string[];
  waves: string[][];
  dependencies: Readonly<Record<string, string[]>>;
  dependents: Readonly<Record<string, string[]>>;
}

export interface NodeExecutionContext {
  node: StudioNode;
  dependencies: readonly string[];
  upstreamOutputs: Readonly<Record<string, unknown>>;
  inputs: Readonly<Record<string, unknown>>;
  signal: AbortSignal;
}

export interface NodeExecutionResult {
  output: unknown;
  tokenMetrics?: TokenMetrics;
  costMetrics?: CostMetrics;
  cacheMetrics?: CacheMetrics;
}

export type NodeExecutor = (ctx: NodeExecutionContext) => Promise<NodeExecutionResult | unknown> | NodeExecutionResult | unknown;
export type GraphExecutors = NodeExecutor | { byType?: Partial<Record<NodeType, NodeExecutor>>; byId?: Record<string, NodeExecutor>; fallback?: NodeExecutor };

export interface ExecuteGraphOptions {
  pipelineId?: string;
  traceId?: string;
  initialInputs?: Record<string, unknown>;
  concurrency?: number;
  timeoutMs?: number;
  failFast?: boolean;
  signal?: AbortSignal;
}

export interface GraphExecutionResult {
  plan: ExecutionPlan;
  executionOrder: string[];
  completedNodeIds: string[];
  failedNodeIds: string[];
  skippedNodeIds: string[];
  outputs: Record<string, unknown>;
  trace: PipelineExecutionTrace;
}

/** Resolve plano topológico em waves garantindo que predecessores antecedam dependentes. */
export function buildExecutionPlan(nodes: StudioNode[], edges: StudioEdge[]): ExecutionPlan {
  const nodesById = new Map<string, StudioNode>();
  const depsSet = new Map<string, Set<string>>();
  const succSet = new Map<string, Set<string>>();
  for (const node of nodes) {
    if (nodesById.has(node.id)) throw new GraphEngineError('INVALID_GRAPH', `Nó duplicado no grafo: ${node.id}`, { nodeId: node.id });
    nodesById.set(node.id, node);
    depsSet.set(node.id, new Set());
    succSet.set(node.id, new Set());
  }
  const validation = new ExecutionGraph(nodes, edges).validate();
  if (!validation.valid) throw new GraphEngineError('INVALID_GRAPH', validation.errors.join('; '), { details: validation.errors });

  for (const edge of edges) {
    depsSet.get(edge.target)?.add(edge.source);
    succSet.get(edge.source)?.add(edge.target);
  }

  const dependencies: Record<string, string[]> = {};
  const dependents: Record<string, string[]> = {};
  const inDegree = new Map<string, number>();
  let frontier: string[] = [];
  for (const node of nodes) {
    const preds = [...(depsSet.get(node.id) ?? [])];
    dependencies[node.id] = preds;
    dependents[node.id] = [...(succSet.get(node.id) ?? [])];
    inDegree.set(node.id, preds.length);
    if (preds.length === 0) frontier.push(node.id);
  }

  const waves: string[][] = [];
  const order: string[] = [];
  while (frontier.length > 0) {
    waves.push(frontier);
    const next: string[] = [];
    for (const id of frontier) {
      order.push(id);
      for (const target of dependents[id] ?? []) {
        const deg = (inDegree.get(target) ?? 0) - 1;
        inDegree.set(target, deg);
        if (deg === 0) next.push(target);
      }
    }
    frontier = next;
  }

  if (order.length !== nodes.length) throw new GraphEngineError('INVALID_GRAPH', 'O grafo de execucao contem ciclos direcionados (deve ser um DAG)');
  return { nodesById, order, waves, dependencies, dependents };
}

function resolveExecutor(node: StudioNode, executors: GraphExecutors): NodeExecutor {
  if (typeof executors === 'function') return executors;
  const found = executors.byId?.[node.id] ?? executors.byType?.[node.type] ?? executors.fallback;
  if (!found) throw new GraphEngineError('MISSING_EXECUTOR', `Nenhum executor para o nó "${node.id}" (tipo "${node.type}")`, { nodeId: node.id });
  return found;
}

async function runGuarded(
  fn: () => Promise<NodeExecutionResult | unknown> | NodeExecutionResult | unknown,
  nodeId: string,
  timeoutMs: number | undefined,
  signal: AbortSignal,
  stateMachine: NodeStateMachine,
): Promise<NodeExecutionResult> {
  if (signal.aborted) throw new GraphEngineError('EXECUTION_ABORTED', 'Execução cancelada', { nodeId });
  const hasTimeout = typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  if (hasTimeout) stateMachine.setTimeout(nodeId, timeoutMs);

  const guard = new Promise<never>((_, reject) => {
    onAbort = () => reject(new GraphEngineError('EXECUTION_ABORTED', 'Execução cancelada', { nodeId }));
    signal.addEventListener('abort', onAbort, { once: true });
    if (hasTimeout) timer = setTimeout(() => reject(new Error(`Timeout de execucao excedido (${timeoutMs}ms)`)), timeoutMs);
  });
  try {
    const raw = await Promise.race([Promise.resolve().then(fn), guard]);
    return raw && typeof raw === 'object' && 'output' in raw ? (raw as NodeExecutionResult) : { output: raw };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (onAbort) signal.removeEventListener('abort', onAbort);
    stateMachine.clearTimeout(nodeId);
  }
}

/** Motor de execução topológica que agenda nós assim que predecessores concluem. */
export class GraphExecutionEngine {
  private readonly nodes: StudioNode[];
  private readonly edges: StudioEdge[];
  private readonly stateMachine: NodeStateMachine;

  constructor(nodes: StudioNode[], edges: StudioEdge[], stateMachine = new NodeStateMachine()) {
    this.nodes = [...nodes];
    this.edges = [...edges];
    this.stateMachine = stateMachine;
  }

  public getPlan(): ExecutionPlan {
    return buildExecutionPlan(this.nodes, this.edges);
  }

  public async execute(executors: GraphExecutors, options: ExecuteGraphOptions = {}): Promise<GraphExecutionResult> {
    const plan = this.getPlan();
    const resolved = new Map(plan.order.map((id) => [id, resolveExecutor(plan.nodesById.get(id)!, executors)]));
    const failFast = options.failFast ?? true;
    const maxConc = typeof options.concurrency === 'number' && Number.isFinite(options.concurrency) ? Math.max(1, Math.floor(options.concurrency)) : Infinity;

    const controller = new AbortController();
    const external = options.signal;
    const forwardAbort = () => controller.abort(external?.reason);
    if (external) external.aborted ? controller.abort(external.reason) : external.addEventListener('abort', forwardAbort, { once: true });

    const pipelineStart = Date.now();
    const outputs: Record<string, unknown> = {};
    const executionOrder: string[] = [];
    const completedNodeIds: string[] = [];
    const failedNodeIds: string[] = [];
    const skippedNodeIds: string[] = [];
    const spans: NodeExecutionSpan[] = [];
    const remainingDeps = new Map<string, number>();
    const edgesByTarget = new Map<string, StudioEdge[]>();
    for (const id of plan.order) {
      remainingDeps.set(id, (plan.dependencies[id] ?? []).length);
      this.stateMachine.transition(id, 'queued');
    }
    for (const edge of this.edges) {
      const list = edgesByTarget.get(edge.target);
      if (list) list.push(edge);
      else edgesByTarget.set(edge.target, [edge]);
    }

    const queue = [...(plan.waves[0] ?? [])];
    let head = 0;
    const blocked = new Set<string>();
    const active = new Set<Promise<void>>();
    let fatalError: unknown = null;

    const skipDownstream = (failedId: string) => {
      for (const stack = [...(plan.dependents[failedId] ?? [])]; stack.length > 0; ) {
        const nextId = stack.pop()!;
        if (blocked.has(nextId)) continue;
        blocked.add(nextId);
        skippedNodeIds.push(nextId);
        if (this.stateMachine.getState(nextId) === 'queued') this.stateMachine.transition(nextId, 'idle');
        stack.push(...(plan.dependents[nextId] ?? []));
      }
    };

    const launch = (id: string) => {
      const node = plan.nodesById.get(id)!;
      const deps = plan.dependencies[id] ?? [];
      const upstreamOutputs = Object.fromEntries(deps.map((depId) => [depId, outputs[depId]]));
      const inputs: Record<string, unknown> = { ...(options.initialInputs ?? {}), ...upstreamOutputs };
      for (const edge of edgesByTarget.get(id) ?? []) {
        if (!edge.targetHandle || !Object.hasOwn(outputs, edge.source)) continue;
        const srcOut = outputs[edge.source];
        const isPortMap = srcOut !== null && typeof srcOut === 'object' && Reflect.get(srcOut, Symbol.for('agent-studio.portOutputs')) === true;
        inputs[edge.targetHandle] = isPortMap && edge.sourceHandle && Object.hasOwn(srcOut, edge.sourceHandle) ? (srcOut as Record<string, unknown>)[edge.sourceHandle] : srcOut;
      }

      const task = (async () => {
        const startTimeMs = Date.now();
        this.stateMachine.transition(id, 'running');
        executionOrder.push(id);
        try {
          const res = await runGuarded(() => resolved.get(id)!({ node, dependencies: deps, upstreamOutputs, inputs, signal: controller.signal }), id, options.timeoutMs, controller.signal, this.stateMachine);
          const endTimeMs = Math.max(startTimeMs, Date.now());
          this.stateMachine.transition(id, 'success');
          outputs[id] = res.output;
          completedNodeIds.push(id);
          spans.push(createExecutionSpan({ spanId: `span-${id}-${spans.length + 1}`, nodeId: id, nodeType: node.type, startTimeMs, endTimeMs, status: 'ok', tokenMetrics: res.tokenMetrics, costMetrics: res.costMetrics, cacheMetrics: res.cacheMetrics }));
          if (!controller.signal.aborted) {
            for (const succId of plan.dependents[id] ?? []) {
              if (blocked.has(succId)) continue;
              const nextDeg = (remainingDeps.get(succId) ?? 0) - 1;
              remainingDeps.set(succId, nextDeg);
              if (nextDeg === 0) queue.push(succId);
            }
          }
        } catch (err) {
          const endTimeMs = Math.max(startTimeMs, Date.now());
          const message = err instanceof Error ? err.message : String(err);
          const stack = err instanceof Error ? err.stack : undefined;
          if (this.stateMachine.getState(id) === 'running') this.stateMachine.transition(id, 'error', message, stack);
          failedNodeIds.push(id);
          spans.push(createExecutionSpan({ spanId: `span-${id}-${spans.length + 1}`, nodeId: id, nodeType: node.type, startTimeMs, endTimeMs, status: 'error', error: message }));
          if (failFast) {
            fatalError ??= err instanceof GraphEngineError ? err : new GraphEngineError('NODE_FAILED', `Falha no nó "${id}": ${message}`, { nodeId: id, cause: err });
            controller.abort(fatalError);
          } else {
            skipDownstream(id);
          }
        }
      })().finally(() => void active.delete(task));
      active.add(task);
    };

    try {
      while ((head < queue.length && !controller.signal.aborted) || active.size > 0) {
        while (head < queue.length && !controller.signal.aborted && active.size < maxConc) {
          const nextId = queue[head++]!;
          if (!blocked.has(nextId)) launch(nextId);
        }
        if (active.size > 0) await Promise.race(active);
      }
    } finally {
      external?.removeEventListener('abort', forwardAbort);
    }

    if (controller.signal.aborted) {
      for (const id of plan.order) {
        if (this.stateMachine.getState(id) === 'queued') {
          this.stateMachine.transition(id, 'idle');
          if (!blocked.has(id) && !failedNodeIds.includes(id)) skippedNodeIds.push(id);
        }
      }
      if (fatalError) throw fatalError;
      throw new GraphEngineError('EXECUTION_ABORTED', 'Execução abortada pelo chamador');
    }

    const pipelineEnd = Math.max(pipelineStart, Date.now());
    const summary = aggregateTraceMetrics(spans);
    const trace = PipelineExecutionTraceSchema.parse({
      traceId: options.traceId ?? `trace-${pipelineStart}`,
      pipelineId: options.pipelineId ?? 'pipeline-default',
      startTimeMs: pipelineStart,
      endTimeMs: pipelineEnd,
      totalDurationMs: Math.max(summary.totalDurationMs, pipelineEnd - pipelineStart),
      totalTokens: summary.totalTokens,
      totalEstimatedCostUsd: summary.totalEstimatedCostUsd,
      spans,
    });
    return { plan, executionOrder, completedNodeIds, failedNodeIds, skippedNodeIds, outputs, trace };
  }
}
