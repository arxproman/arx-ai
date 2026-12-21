import { checkAnatomyCommand, type AnatomyCommand } from '@/modules/anatomy/commands';
import { isModuleId, type ModuleId } from '@/lib/modules';
import type { ShapeKind } from '@/lib/bus';

export type AgentCommand =
  | { type: 'open'; module: ModuleId }
  | { type: 'anatomy'; command: AnatomyCommand }
  | { type: 'shape'; shape: ShapeKind };

const SHAPES: ShapeKind[] = ['line', 'circle', 'square', 'cube', 'sphere'];

export function checkAgentCommand(value: unknown): AgentCommand | null {
  const v = (value ?? {}) as Record<string, unknown>;
  if (v.type === 'open' && isModuleId(v.module)) return { type: 'open', module: v.module };
  if (v.type === 'shape' && SHAPES.includes(v.shape as ShapeKind)) return { type: 'shape', shape: v.shape as ShapeKind };
  if (v.type === 'anatomy') {
    const command = checkAnatomyCommand(v.command);
    if (command) return { type: 'anatomy', command };
  }
  return null;
}

type Listener = (command: AgentCommand) => void;
// Route handlers are bundled separately, so the listener set lives on the process.
const store = globalThis as typeof globalThis & { arxListeners?: Set<Listener> };
const listeners = (store.arxListeners ??= new Set());

export function listen(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Returns how many open ARX windows received the command. */
export function send(command: AgentCommand): number {
  listeners.forEach(listener => listener(command));
  return listeners.size;
}
