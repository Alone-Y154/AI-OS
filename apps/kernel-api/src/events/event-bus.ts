export interface SequencedKernelEvent {
  id: string;
  goalId?: string | null;
  type: string;
  timestamp: string;
  sequence: number;
}

type EventListener = (event: SequencedKernelEvent) => void;

/**
 * In-process wake-up transport for live clients. SQLite remains the durable
 * source of truth, so reconnecting clients replay by journal sequence first.
 */
export class KernelEventBus {
  private readonly listeners = new Map<string, Set<EventListener>>();

  publish(event: SequencedKernelEvent): void {
    if (!event.goalId) return;
    for (const listener of this.listeners.get(event.goalId) ?? []) {
      try {
        listener(event);
      } catch {
        // Listener lifetimes are independent; SQLite journal replay is authoritative.
      }
    }
  }

  subscribe(goalId: string, listener: EventListener): () => void {
    const listeners = this.listeners.get(goalId) ?? new Set<EventListener>();
    listeners.add(listener);
    this.listeners.set(goalId, listeners);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.listeners.delete(goalId);
    };
  }

  listenerCount(goalId: string): number {
    return this.listeners.get(goalId)?.size ?? 0;
  }
}
