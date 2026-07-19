import { z } from "zod";

import { IdSchema, IsoTimestampSchema, JsonObjectSchema } from "./common.js";

export const JournalEventTypeValues = [
  "goal.created",
  "goal.compiled",
  "goal.status_changed",
  "goal.cancelled",
  "goal.completed",
  "task.created",
  "task.state_changed",
  "agent.created",
  "agent.state_changed",
  "agent.checkpointed",
  "context.allocated",
  "context.page_faulted",
  "context.page_fault_resolved",
  "context.read",
  "context.access_denied",
  "capability.granted",
  "capability.revoked",
  "capability.invocation_requested",
  "capability.invoked",
  "approval.requested",
  "approval.decided",
  "model.requested",
  "model.responded",
  "model.failed",
  "artifact.created",
  "workspace.composed",
  "verification.started",
  "verification.check_completed",
  "verification.completed",
  "synthesis.requested",
  "synthesis.completed",
  "error.recorded",
] as const;
export const JournalEventTypeSchema = z.enum(JournalEventTypeValues);
export type JournalEventType = z.infer<typeof JournalEventTypeSchema>;

export const JournalEventActorSchema = z.strictObject({
  type: z.enum(["user", "agent", "system", "model", "capability_provider"]),
  id: IdSchema,
});
export type JournalEventActor = z.infer<typeof JournalEventActorSchema>;

export const JournalEventSchema = z.strictObject({
  id: IdSchema,
  sequence: z.number().int().nonnegative(),
  type: JournalEventTypeSchema,
  aggregateType: z.enum([
    "goal",
    "task",
    "agent",
    "context",
    "capability",
    "approval",
    "model",
    "artifact",
    "workspace",
    "verification",
    "synthesis",
    "system",
  ]),
  aggregateId: IdSchema,
  goalId: IdSchema.nullable(),
  agentId: IdSchema.nullable(),
  taskId: IdSchema.nullable(),
  actor: JournalEventActorSchema,
  timestamp: IsoTimestampSchema,
  correlationId: IdSchema,
  causationId: IdSchema.nullable(),
  payload: JsonObjectSchema,
});
export type JournalEvent = z.infer<typeof JournalEventSchema>;

export const EventStreamMessageSchema = JournalEventSchema;
export type EventStreamMessage = JournalEvent;
