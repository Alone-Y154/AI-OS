import { fireEvent, render, screen } from "@testing-library/react";
import { TrustedComponentTypeValues } from "@aether-os/contracts";
import {
  normalizeWorkspaceManifest,
  trustedComponentTypes,
  WorkspaceManifestValidationError,
} from "../domain/normalize";
import type { GoalSnapshot, WorkspaceView } from "../domain/types";
import { ManifestRenderer, computeTaskDepths } from "./manifest";

const snapshot: GoalSnapshot = {
  goal: null,
  tasks: [],
  agents: [],
  artifacts: [],
  approvals: [],
  memoryPages: [],
  capabilities: [],
  models: [],
  workspace: null,
  events: [],
  health: null,
  verification: null,
};

describe("trusted manifest renderer", () => {
  it("maps every canonical component type into the compiled registry and preserves placement/actions", () => {
    const manifest = normalizeWorkspaceManifest({
      data: {
        id: "workspace-test",
        goalId: "goal-test",
        title: "Launch room",
        layout: {
          kind: "responsive_grid",
          columns: 12,
          rowHeight: 80,
          gap: 12,
          breakpoints: { compact: 480, medium: 900, expanded: 1280 },
        },
        components: TrustedComponentTypeValues.map((type, index) => ({
          id: `component-${index}`,
          type,
          title: type,
          placement: {
            column: 0,
            row: index,
            width: index === 0 ? 12 : 6,
            height: 2,
            minWidth: null,
            minHeight: null,
          },
          props: {},
          dataBindings: [],
          actionIds: index === 0 ? ["action-refresh"] : [],
          visibilityRules: [],
        })),
        actions: [
          {
            id: "action-refresh",
            type: "component.refresh",
            label: "Refresh",
            payload: {},
            requiresConfirmation: false,
          },
        ],
        version: 1,
        createdAt: "2026-07-19T00:00:00.000Z",
        updatedAt: "2026-07-19T00:00:00.000Z",
      },
    });
    expect(manifest).not.toBeNull();
    expect(
      manifest?.components.every((component) =>
        trustedComponentTypes.has(component.type),
      ),
    ).toBe(true);
    expect(manifest?.components[0].span).toBe("full");
    expect(manifest?.components[1].span).toBe("half");
    expect(manifest?.components[0].actionIds).toEqual(["action-refresh"]);
  });

  it("fails closed when a kernel manifest does not satisfy the shared schema", () => {
    expect(() =>
      normalizeWorkspaceManifest({
        id: "bad",
        components: [{ type: "script.execute" }],
      }),
    ).toThrow(WorkspaceManifestValidationError);
  });

  it("renders unknown local component specifications as blocked instead of executing them", () => {
    const manifest: WorkspaceView = {
      id: "local-test",
      components: [{ id: "unknown", type: "script.execute", span: "full" }],
    };
    render(
      <ManifestRenderer
        manifest={manifest}
        snapshot={snapshot}
        onApprovalDecision={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "Component blocked" }),
    ).toBeInTheDocument();
    expect(screen.getByText("script.execute")).toBeInTheDocument();
  });

  it("renders persisted verification failure evidence without inferring success from event names", () => {
    const manifest: WorkspaceView = {
      id: "verification-test",
      components: [
        { id: "verification", type: "verification-status", span: "full" },
      ],
    };
    const failedSnapshot: GoalSnapshot = {
      ...snapshot,
      events: [
        {
          id: "evt-verification",
          type: "verification.completed",
          timestamp: "2026-07-19T00:00:00.000Z",
          payload: {},
        },
      ],
      verification: {
        id: "verification-1",
        goalId: "goal-test",
        subjectType: "goal",
        subjectId: "goal-test",
        status: "failed",
        checks: [
          {
            id: "check-1",
            kind: "required_artifact",
            description: "Launch brief exists",
            required: true,
            status: "failed",
            message: "Artifact missing",
            evidence: {},
            checkedAt: "2026-07-19T00:00:00.000Z",
          },
        ],
        verifier: {
          id: "kernel.verifier",
          kind: "deterministic",
          modelProviderId: null,
          modelId: null,
        },
        summary: "One required check failed.",
        metadata: {},
        startedAt: "2026-07-19T00:00:00.000Z",
        completedAt: "2026-07-19T00:00:01.000Z",
      },
    };
    render(
      <ManifestRenderer
        manifest={manifest}
        snapshot={failedSnapshot}
        onApprovalDecision={vi.fn()}
      />,
    );
    expect(screen.getByText("Verification failed")).toBeInTheDocument();
    expect(screen.queryByText("Outcome verified")).not.toBeInTheDocument();
    expect(screen.getByText("Artifact missing")).toBeInTheDocument();
  });

  it("loads full context content only through the authorized inspection callback", async () => {
    const address = "ctx://goals/goal-test/page-1";
    const contentHash = `sha256:${"0".repeat(64)}`;
    const page = {
      address,
      type: "semantic" as const,
      summary: "Positioning constraints for the launch.",
      fullContentRef: "memory://goal-test/page-1",
      provenance: {
        sourceType: "goal" as const,
        sourceId: "goal-test",
        createdBy: "kernel",
        capturedAt: "2026-07-19T00:00:00.000Z",
        derivation: [],
      },
      confidence: 0.98,
      importance: 0.9,
      privacyClassification: "internal" as const,
      accessPolicy: {
        allowedGoalIds: ["goal-test"],
        allowedAgentIds: ["agent-test"],
        requiredCapabilities: ["memory.read"],
        providerUse: "local_only" as const,
      },
      relationships: [],
      createdAt: "2026-07-19T00:00:00.000Z",
      updatedAt: "2026-07-19T00:00:00.000Z",
      lastAccessedAt: null,
      contentHash,
      version: 1,
    };
    const onInspectMemory = vi.fn().mockResolvedValue({
      page,
      content: {
        address,
        version: 1,
        contentHash,
        contentType: "text/plain",
        encoding: "utf8",
        content: "Never publish without explicit approval.",
      },
    });
    const manifest: WorkspaceView = {
      id: "memory-test",
      components: [{ id: "memory", type: "memory-index", span: "full" }],
    };
    render(
      <ManifestRenderer
        manifest={manifest}
        snapshot={{ ...snapshot, memoryPages: [page] }}
        onApprovalDecision={vi.fn()}
        onInspectMemory={onInspectMemory}
      />,
    );
    fireEvent.click(
      screen.getByRole("option", { name: /Positioning constraints/ }),
    );
    expect(
      await screen.findByText("Never publish without explicit approval."),
    ).toBeInTheDocument();
    expect(onInspectMemory).toHaveBeenCalledWith(address);
    expect(screen.getByText(/memory\.read/)).toBeInTheDocument();
  });

  it("computes deterministic dependency depths and contains cycles safely", () => {
    expect(
      computeTaskDepths([
        { id: "a", dependsOn: [] },
        { id: "b", dependsOn: ["a"] },
        { id: "c", dependsOn: ["b"] },
      ]).get("c"),
    ).toBe(2);
    const cyclic = computeTaskDepths([
      { id: "a", dependsOn: ["b"] },
      { id: "b", dependsOn: ["a"] },
    ]);
    expect(cyclic.get("a")).toBeTypeOf("number");
  });
});
