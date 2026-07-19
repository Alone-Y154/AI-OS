import type {
  GoalContract,
  JsonObject,
  WorkspaceComponent,
  WorkspaceManifest,
} from "@aether-os/contracts";
import { EventJournal } from "../events/journal.js";
import { KernelStore } from "../persistence/store.js";
import { now } from "../util.js";

function component(
  id: string,
  type: WorkspaceComponent["type"],
  title: string,
  placement: WorkspaceComponent["placement"],
  source: WorkspaceComponent["dataBindings"][number]["source"],
  actionIds: string[] = [],
  props: JsonObject = {},
): WorkspaceComponent {
  return {
    id,
    type,
    title,
    placement,
    props,
    dataBindings: [
      {
        target: "data",
        source,
        selector: "$",
        refresh: "event_driven",
        pollIntervalMs: null,
      },
    ],
    actionIds,
    visibilityRules: [],
  };
}

export class WorkspaceComposer {
  constructor(
    private readonly store: KernelStore,
    private readonly journal: EventJournal,
  ) {}

  compose(goal: GoalContract): WorkspaceManifest {
    const existing = this.store.getWorkspaceByGoal<WorkspaceManifest>(goal.id);
    const timestamp = now();
    const actions: WorkspaceManifest["actions"] = [
      {
        id: "goal.run",
        type: "goal.run",
        label: "Run goal",
        payload: { goalId: goal.id },
        requiresConfirmation: false,
      },
      {
        id: "goal.cancel",
        type: "goal.cancel",
        label: "Cancel goal",
        payload: { goalId: goal.id },
        requiresConfirmation: true,
      },
      {
        id: "approval.approve",
        type: "approval.approve",
        label: "Approve",
        payload: { goalId: goal.id },
        requiresConfirmation: true,
      },
      {
        id: "approval.reject",
        type: "approval.reject",
        label: "Reject",
        payload: { goalId: goal.id },
        requiresConfirmation: true,
      },
      {
        id: "memory.resolve",
        type: "memory.resolve",
        label: "Resolve context",
        payload: { goalId: goal.id },
        requiresConfirmation: false,
      },
      {
        id: "artifact.open",
        type: "artifact.open",
        label: "Open artifact",
        payload: { goalId: goal.id },
        requiresConfirmation: false,
      },
    ];
    const manifest: WorkspaceManifest = {
      id: existing?.id ?? `workspace_${goal.id}`,
      goalId: goal.id,
      title: "Privacy-first launch studio",
      layout: {
        kind: "responsive_grid",
        columns: 12,
        rowHeight: 72,
        gap: 16,
        breakpoints: { compact: 640, medium: 1024, expanded: 1440 },
      },
      components: [
        component(
          "goal.overview",
          "goal.overview",
          "Mission",
          { column: 0, row: 0, width: 8, height: 2, minWidth: 4, minHeight: 2 },
          "goal",
          ["goal.run", "goal.cancel"],
        ),
        component(
          "metric.status",
          "metric.status_cards",
          "Kernel status",
          { column: 8, row: 0, width: 4, height: 2, minWidth: 3, minHeight: 2 },
          "goal",
        ),
        component(
          "task.graph",
          "task.graph",
          "Execution graph",
          { column: 0, row: 2, width: 7, height: 4, minWidth: 5, minHeight: 3 },
          "tasks",
        ),
        component(
          "agent.status",
          "agent.status_list",
          "Agent processes",
          { column: 7, row: 2, width: 5, height: 4, minWidth: 4, minHeight: 3 },
          "agents",
        ),
        component(
          "approval.queue",
          "approval.queue",
          "Approval queue",
          { column: 0, row: 6, width: 5, height: 3, minWidth: 4, minHeight: 2 },
          "approvals",
          ["approval.approve", "approval.reject"],
        ),
        component(
          "memory.inspector",
          "memory.inspector",
          "Semantic memory",
          { column: 5, row: 6, width: 3, height: 3, minWidth: 3, minHeight: 2 },
          "memory",
          ["memory.resolve"],
        ),
        component(
          "artifact.viewer",
          "artifact.viewer",
          "Artifacts",
          { column: 8, row: 6, width: 4, height: 3, minWidth: 3, minHeight: 2 },
          "artifacts",
          ["artifact.open"],
        ),
        component(
          "verification.panel",
          "verification.panel",
          "Verification gate",
          { column: 0, row: 9, width: 5, height: 3, minWidth: 4, minHeight: 2 },
          "verification",
        ),
        component(
          "event.timeline",
          "event.timeline",
          "Event journal",
          { column: 5, row: 9, width: 7, height: 3, minWidth: 5, minHeight: 2 },
          "events",
        ),
      ],
      actions,
      version: (existing?.version ?? 0) + 1,
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    this.store.putWorkspace(manifest);
    this.journal.record(goal.id, "workspace.composed", {
      operation: existing ? "updated" : "created",
      workspaceId: manifest.id,
      version: manifest.version,
      componentCount: manifest.components.length,
    });
    return manifest;
  }
}
