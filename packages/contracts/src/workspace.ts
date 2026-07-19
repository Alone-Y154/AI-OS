import { z } from "zod";

import { IdSchema, IsoTimestampSchema, JsonObjectSchema } from "./common.js";

export const TrustedComponentTypeValues = [
  "goal.overview",
  "goal.command_input",
  "agent.graph",
  "agent.status_list",
  "task.graph",
  "memory.inspector",
  "memory.context_page",
  "capability.list",
  "approval.queue",
  "artifact.viewer",
  "event.timeline",
  "verification.panel",
  "metric.status_cards",
  "document.markdown",
  "inspector.key_value",
] as const;
export const TrustedComponentTypeSchema = z.enum(TrustedComponentTypeValues);
export type TrustedComponentType = z.infer<typeof TrustedComponentTypeSchema>;

export const WorkspaceActionTypeValues = [
  "goal.compile",
  "goal.run",
  "goal.cancel",
  "memory.resolve",
  "approval.approve",
  "approval.reject",
  "artifact.open",
  "component.refresh",
] as const;
export const WorkspaceActionTypeSchema = z.enum(WorkspaceActionTypeValues);
export type WorkspaceActionType = z.infer<typeof WorkspaceActionTypeSchema>;

export const DataBindingSchema = z.strictObject({
  target: z.string().min(1).max(256),
  source: z.enum([
    "goal",
    "tasks",
    "agents",
    "memory",
    "capabilities",
    "approvals",
    "artifacts",
    "events",
    "verification",
  ]),
  selector: z.string().min(1).max(1000),
  refresh: z.enum(["snapshot", "event_driven", "poll"]),
  pollIntervalMs: z.number().int().positive().nullable(),
});
export type DataBinding = z.infer<typeof DataBindingSchema>;

export const VisibilityRuleSchema = z.strictObject({
  source: z.enum(["goal", "component", "system"]),
  selector: z.string().min(1).max(1000),
  operator: z.enum(["equals", "not_equals", "in", "exists"]),
  value: z
    .union([z.string(), z.number(), z.boolean(), z.array(z.string())])
    .nullable(),
});
export type VisibilityRule = z.infer<typeof VisibilityRuleSchema>;

export const WorkspaceActionSchema = z.strictObject({
  id: IdSchema,
  type: WorkspaceActionTypeSchema,
  label: z.string().min(1).max(128),
  payload: JsonObjectSchema,
  requiresConfirmation: z.boolean(),
});
export type WorkspaceAction = z.infer<typeof WorkspaceActionSchema>;

export const ComponentPlacementSchema = z.strictObject({
  column: z.number().int().nonnegative(),
  row: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  minWidth: z.number().int().positive().nullable(),
  minHeight: z.number().int().positive().nullable(),
});
export type ComponentPlacement = z.infer<typeof ComponentPlacementSchema>;

export const WorkspaceComponentSchema = z.strictObject({
  id: IdSchema,
  type: TrustedComponentTypeSchema,
  title: z.string().min(1).max(256).nullable(),
  placement: ComponentPlacementSchema,
  props: JsonObjectSchema,
  dataBindings: z.array(DataBindingSchema),
  actionIds: z.array(IdSchema),
  visibilityRules: z.array(VisibilityRuleSchema),
});
export type WorkspaceComponent = z.infer<typeof WorkspaceComponentSchema>;

export const WorkspaceLayoutSchema = z.strictObject({
  kind: z.literal("responsive_grid"),
  columns: z.number().int().positive().max(24),
  rowHeight: z.number().int().positive(),
  gap: z.number().int().nonnegative(),
  breakpoints: z.strictObject({
    compact: z.number().int().positive(),
    medium: z.number().int().positive(),
    expanded: z.number().int().positive(),
  }),
});
export type WorkspaceLayout = z.infer<typeof WorkspaceLayoutSchema>;

export const WorkspaceManifestSchema = z
  .strictObject({
    id: IdSchema,
    goalId: IdSchema,
    title: z.string().min(1).max(256),
    layout: WorkspaceLayoutSchema,
    components: z.array(WorkspaceComponentSchema).min(1),
    actions: z.array(WorkspaceActionSchema),
    version: z.number().int().positive(),
    createdAt: IsoTimestampSchema,
    updatedAt: IsoTimestampSchema,
  })
  .superRefine((manifest, context) => {
    const componentIds = new Set(
      manifest.components.map((component) => component.id),
    );
    if (componentIds.size !== manifest.components.length) {
      context.addIssue({
        code: "custom",
        path: ["components"],
        message: "Component IDs must be unique",
      });
    }
    const actionIds = new Set(manifest.actions.map((action) => action.id));
    if (actionIds.size !== manifest.actions.length) {
      context.addIssue({
        code: "custom",
        path: ["actions"],
        message: "Action IDs must be unique",
      });
    }
    manifest.components.forEach((component, componentIndex) => {
      component.actionIds.forEach((actionId) => {
        if (!actionIds.has(actionId)) {
          context.addIssue({
            code: "custom",
            path: ["components", componentIndex, "actionIds"],
            message: `Unknown action ${actionId}`,
          });
        }
      });
    });
  });
export type WorkspaceManifest = z.infer<typeof WorkspaceManifestSchema>;
