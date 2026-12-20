import {
  Bot,
  ChevronDown,
  CircleCheck,
  CircleDashed,
  CircleX,
  Clock,
  Code2,
  Copy,
  DollarSign,
  Download,
  Ellipsis,
  FileCode2,
  FileText,
  FolderOpen,
  Keyboard,
  LoaderCircle,
  type LucideProps,
  Network,
  PanelRight,
  Pause,
  Pencil,
  Play,
  Plus,
  Redo2,
  Search,
  Server,
  Settings,
  Sparkles,
  Square,
  Store,
  Trash2,
  TriangleAlert,
  Undo2,
  Workflow,
  Wrench,
  X,
  Zap,
} from "lucide-react";

/**
 * Catálogo de ícones do estúdio: o código pede pelo significado ("run"),
 * não pelo desenho ("Play"), e trocar o desenho é mudar uma linha aqui.
 */
export const icons = {
  agent: Bot,
  flow: Workflow,
  tool: Wrench,
  mcpServer: Server,
  cost: DollarSign,
  run: Play,
  pause: Pause,
  stop: Square,
  success: CircleCheck,
  error: CircleX,
  warning: TriangleAlert,
  loading: LoaderCircle,
  idle: CircleDashed,
  queued: Clock,
  rename: Pencil,
  cache: Zap,
  add: Plus,
  copy: Copy,
  code: Code2,
  fileCode: FileCode2,
  fileText: FileText,
  folder: FolderOpen,
  panelRight: PanelRight,
  sparkles: Sparkles,
  store: Store,
  download: Download,
  layout: Network,
  undo: Undo2,
  redo: Redo2,
  delete: Trash2,
  search: Search,
  settings: Settings,
  keyboard: Keyboard,
  more: Ellipsis,
  expand: ChevronDown,
  close: X,
} as const;

export type IconName = keyof typeof icons;

export type IconProps = Omit<LucideProps, "ref"> & {
  name: IconName;
  /** Com rótulo o ícone é anunciado como imagem; sem ele fica decorativo (aria-hidden). */
  label?: string;
};

export function Icon({ name, label, size = 16, ...props }: IconProps) {
  const Component = icons[name];
  return label ? (
    <Component size={size} role="img" aria-label={label} {...props} />
  ) : (
    <Component size={size} aria-hidden="true" {...props} />
  );
}
