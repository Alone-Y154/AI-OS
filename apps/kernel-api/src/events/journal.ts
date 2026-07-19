import type {
  JournalEvent,
  JournalEventActor,
  JournalEventType,
  JsonObject,
} from "@aether-os/contracts";
import { KernelEventBus } from "./event-bus.js";
import { KernelStore } from "../persistence/store.js";
import { id, now } from "../util.js";

export type JournalActor = JournalEventActor;
export type KernelJournalEvent = JournalEvent;

export interface JournalRecordOptions {
  actor?: JournalActor;
  aggregateType?: JournalEvent["aggregateType"];
  aggregateId?: string;
  agentId?: string | null;
  taskId?: string | null;
  correlationId?: string;
  causationId?: string | null;
}

function aggregateFor(type: JournalEventType): JournalEvent["aggregateType"] {
  const prefix = type.split(".")[0];
  if (prefix === "context") return "context";
  if (prefix === "error") return "system";
  if (
    prefix === "goal" ||
    prefix === "task" ||
    prefix === "agent" ||
    prefix === "capability" ||
    prefix === "approval" ||
    prefix === "model" ||
    prefix === "artifact" ||
    prefix === "workspace" ||
    prefix === "verification" ||
    prefix === "synthesis"
  ) {
    return prefix;
  }
  return "system";
}

export class EventJournal {
  constructor(
    private readonly store: KernelStore,
    private readonly bus: KernelEventBus,
  ) {}

  record(
    goalId: string | null,
    type: JournalEventType,
    payload: JsonObject = {},
    options: JournalRecordOptions = {},
  ): KernelJournalEvent {
    const eventId = id("evt");
    const event = this.store.appendEvent<
      Omit<JournalEvent, "sequence"> & { sequence?: number }
    >({
      id: eventId,
      goalId,
      type,
      aggregateType: options.aggregateType ?? aggregateFor(type),
      aggregateId: options.aggregateId ?? goalId ?? "aether.system",
      agentId:
        options.agentId ??
        (options.actor?.type === "agent" ? options.actor.id : null),
      taskId: options.taskId ?? null,
      timestamp: now(),
      actor: options.actor ?? { type: "system", id: "aether.kernel" },
      correlationId: options.correlationId ?? goalId ?? eventId,
      causationId: options.causationId ?? null,
      payload,
    });
    this.store.afterCommit(() => this.bus.publish(event));
    return event;
  }

  list(goalId: string, afterSequence = 0, limit = 1_000): KernelJournalEvent[] {
    return this.store.listEvents<KernelJournalEvent>(
      goalId,
      afterSequence,
      limit,
    );
  }

  /** Trusted internal audit path. Public transports remain bounded and paged. */
  listAll(goalId: string, afterSequence = 0): KernelJournalEvent[] {
    const events: KernelJournalEvent[] = [];
    let cursor = afterSequence;
    while (true) {
      const page = this.store.listEvents<KernelJournalEvent>(
        goalId,
        cursor,
        10_000,
      );
      events.push(...page);
      if (page.length < 10_000) return events;
      const nextCursor = page.at(-1)?.sequence;
      if (nextCursor === undefined || nextCursor <= cursor) return events;
      cursor = nextCursor;
    }
  }
}
