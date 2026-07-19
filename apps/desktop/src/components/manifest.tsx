import { useMemo, useState } from "react";
import type { CSSProperties } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowUpRight,
  Blocks,
  Bot,
  BrainCircuit,
  CheckCircle2,
  CircleDashed,
  Clock3,
  Code2,
  FileText,
  Fingerprint,
  FolderKanban,
  GitBranch,
  KeyRound,
  Layers3,
  LockKeyhole,
  MemoryStick,
  Orbit,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { trustedComponentTypes } from "../domain/normalize";
import { PRODUCT_NAME } from "../config";
import type {
  AgentView,
  ApprovalView,
  ArtifactView,
  CapabilityGrantView,
  GoalSnapshot,
  RawContextPageFullView,
  TrustedComponentSpec,
  TrustedActionSpec,
  WorkspaceView,
} from "../domain/types";
import {
  canonicalState,
  goalProgress,
  type NavigationId,
} from "../state/desktop";
import {
  EmptyState,
  humanize,
  Panel,
  PanelHeading,
  shortId,
  StatePill,
  formatDate,
  formatTime,
} from "./ui";

export interface ManifestRendererProps {
  manifest: WorkspaceView;
  snapshot: GoalSnapshot;
  onApprovalDecision: (
    approval: ApprovalView,
    decision: "approve" | "reject",
  ) => void;
  onManifestAction?: (action: TrustedActionSpec) => void;
  onInspectMemory?: (address: string) => Promise<RawContextPageFullView>;
  approvalBusy?: boolean;
  approvalSimulation?: boolean;
}

export function ManifestRenderer({
  manifest,
  snapshot,
  onApprovalDecision,
  onManifestAction,
  onInspectMemory,
  approvalBusy,
  approvalSimulation,
}: ManifestRendererProps) {
  if (manifest.components.length === 0) {
    return (
      <EmptyState icon={<Blocks />} title="Workspace awaiting composition">
        The interface composer has not published a component manifest for this
        goal yet.
      </EmptyState>
    );
  }

  return (
    <div
      className="manifest-grid"
      data-manifest-version={manifest.version ?? "unversioned"}
    >
      {manifest.components
        .filter((spec) => componentIsVisible(spec, snapshot))
        .map((spec) => {
          const actions = (manifest.actions ?? []).filter((action) =>
            spec.actionIds?.includes(action.id),
          );
          return (
            <div
              className={`manifest-cell span-${spec.span ?? defaultSpan(spec.type)}`}
              key={spec.id}
            >
              {renderTrustedComponent(
                spec,
                snapshot,
                onApprovalDecision,
                onInspectMemory,
                approvalBusy,
                approvalSimulation,
              )}
              {actions.length ? (
                <div
                  className="manifest-actions"
                  aria-label={`${spec.title ?? spec.type} actions`}
                >
                  {actions.map((action) => {
                    const availability = manifestActionAvailability(
                      action,
                      snapshot,
                      Boolean(onManifestAction),
                    );
                    return (
                      <button
                        className="button button-quiet"
                        key={action.id}
                        disabled={!availability.enabled}
                        title={availability.reason}
                        onClick={() => onManifestAction?.(action)}
                      >
                        {approvalSimulation &&
                        action.type.startsWith("approval.")
                          ? simulationActionLabel(action.label)
                          : action.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
    </div>
  );
}

export function composeSystemManifest(
  view: NavigationId,
  hasGoal: boolean,
): WorkspaceView {
  const map: Record<NavigationId, TrustedComponentSpec[]> = {
    goals: hasGoal
      ? [
          component("goal", "goal-overview", "Goal contract", "full"),
          component("tasks", "task-graph", "Execution graph", "wide"),
          component(
            "verification",
            "verification-status",
            "Verification",
            "half",
          ),
        ]
      : [],
    workspaces: [
      component("goal", "goal-overview", "Active workspace", "full"),
      component("tasks", "task-graph", "Dependency field", "wide"),
      component("agents", "agent-processes", "Agent processes", "full"),
      component(
        "context",
        "context-allocation",
        "Semantic allocations",
        "wide",
      ),
      component("approvals", "approval-queue", "Policy gates", "half"),
      component("artifacts", "artifact-viewer", "Artifacts", "wide"),
      component("verification", "verification-status", "Verification", "half"),
    ],
    agents: [
      component("agents", "agent-processes", "Agent process table", "full"),
      component("tasks", "task-graph", "Scheduler graph", "wide"),
      component("context", "context-allocation", "Process context", "half"),
    ],
    memory: [
      component("memory", "memory-index", "Semantic address space", "full"),
      component("context", "context-allocation", "Active allocations", "full"),
    ],
    capabilities: [
      component(
        "capabilities",
        "capability-index",
        "Capability kernel",
        "full",
      ),
      component("context", "context-allocation", "Active grants", "full"),
    ],
    approvals: [
      component("approvals", "approval-queue", "Approval requests", "full"),
    ],
    artifacts: [
      component("artifacts", "artifact-viewer", "Artifact store", "full"),
      component(
        "verification",
        "verification-status",
        "Verification evidence",
        "wide",
      ),
    ],
    system: [
      component("system", "system-status", "Cognitive kernel", "full"),
      component("timeline", "event-timeline", "Event journal", "full"),
    ],
  };
  return {
    id: `system:${view}`,
    version: 1,
    title: humanize(view),
    components: map[view],
  };
}

function component(
  id: string,
  type: string,
  title: string,
  span: TrustedComponentSpec["span"],
): TrustedComponentSpec {
  return { id, type, title, span };
}

function renderTrustedComponent(
  spec: TrustedComponentSpec,
  snapshot: GoalSnapshot,
  onApprovalDecision: ManifestRendererProps["onApprovalDecision"],
  onInspectMemory: ManifestRendererProps["onInspectMemory"],
  approvalBusy?: boolean,
  approvalSimulation?: boolean,
) {
  if (!trustedComponentTypes.has(spec.type)) {
    return <UntrustedComponent spec={spec} />;
  }
  switch (spec.type) {
    case "goal-overview":
      return <GoalOverview snapshot={snapshot} title={spec.title} />;
    case "task-graph":
      return <TaskGraph snapshot={snapshot} title={spec.title} />;
    case "agent-processes":
      return <AgentProcesses snapshot={snapshot} title={spec.title} />;
    case "context-allocation":
      return <ContextAllocationView snapshot={snapshot} title={spec.title} />;
    case "approval-queue":
      return (
        <ApprovalQueue
          snapshot={snapshot}
          title={spec.title}
          onDecision={onApprovalDecision}
          busy={approvalBusy}
          simulation={approvalSimulation}
        />
      );
    case "artifact-viewer":
      return <ArtifactViewer snapshot={snapshot} title={spec.title} />;
    case "verification-status":
      return <VerificationStatus snapshot={snapshot} title={spec.title} />;
    case "event-timeline":
      return <EventTimeline snapshot={snapshot} title={spec.title} />;
    case "memory-index":
      return (
        <MemoryIndex
          snapshot={snapshot}
          title={spec.title}
          onInspect={onInspectMemory}
        />
      );
    case "capability-index":
      return <CapabilityIndex snapshot={snapshot} title={spec.title} />;
    case "system-status":
      return <SystemStatus snapshot={snapshot} title={spec.title} />;
    default:
      return <UntrustedComponent spec={spec} />;
  }
}

function GoalOverview({ snapshot, title }: ComponentProps) {
  const goal = snapshot.goal;
  if (!goal)
    return (
      <EmptyPanel
        title={title ?? "Goal contract"}
        icon={<Orbit />}
        text="Create a goal to allocate a new cognitive process."
      />
    );
  const progress = goalProgress(goal.status);
  return (
    <Panel className="goal-overview">
      <div
        className="goal-orbit"
        style={{ "--progress": `${progress * 3.6}deg` } as CSSProperties}
        aria-label={`${progress}% lifecycle progress`}
      >
        <div>
          <strong>{progress}</strong>
          <span>%</span>
        </div>
      </div>
      <div className="goal-copy">
        <div className="goal-meta">
          <StatePill state={goal.status} />
          <span>PID {shortId(goal.id)}</span>
          <span>Updated {formatTime(goal.updatedAt)}</span>
        </div>
        <h2>{goal.userIntent}</h2>
        <div className="goal-contract-strip">
          <ContractMetric
            label="Outcomes"
            value={goal.desiredOutcomes.length}
          />
          <ContractMetric label="Constraints" value={goal.constraints.length} />
          <ContractMetric
            label="Criteria"
            value={goal.completionCriteria.length}
          />
          <ContractMetric label="Processes" value={snapshot.agents.length} />
        </div>
      </div>
      <div className="lifecycle-rail" aria-label="Goal lifecycle">
        {["Contract", "Compile", "Execute", "Verify"].map((step, index) => (
          <div
            className={progress >= [8, 22, 40, 86][index] ? "is-reached" : ""}
            key={step}
          >
            <span>{index + 1}</span>
            {step}
          </div>
        ))}
      </div>
    </Panel>
  );
}

function ContractMetric({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <strong>{String(value).padStart(2, "0")}</strong>
      <span>{label}</span>
    </div>
  );
}

function TaskGraph({ snapshot, title }: ComponentProps) {
  if (!snapshot.tasks.length)
    return (
      <EmptyPanel
        title={title ?? "Execution graph"}
        icon={<GitBranch />}
        text="Compilation will materialize a persisted dependency graph here."
      />
    );
  const depths = computeTaskDepths(
    snapshot.tasks.map((task) => ({
      id: task.id,
      dependsOn: task.dependencyIds,
    })),
  );
  const maxDepth = Math.max(0, ...depths.values());
  return (
    <Panel>
      <PanelHeading
        eyebrow="Scheduler / DAG"
        title={title ?? "Execution graph"}
        action={
          <span className="panel-count">{snapshot.tasks.length} nodes</span>
        }
      />
      <div
        className="task-graph"
        role="list"
        aria-label="Task dependency graph"
      >
        {Array.from({ length: maxDepth + 1 }, (_, depth) => (
          <div className="task-column" key={depth}>
            <span className="column-label">
              {depth === 0 ? "Entry" : `Stage ${depth}`}
            </span>
            {snapshot.tasks
              .filter((task) => depths.get(task.id) === depth)
              .map((task) => (
                <article
                  className={`task-node task-${canonicalState(task.state)}`}
                  role="listitem"
                  key={task.id}
                >
                  <div>
                    <span className="node-index">{shortId(task.id)}</span>
                    <StatePill state={task.state} />
                  </div>
                  <h3>{task.title}</h3>
                  <p>
                    {task.description ||
                      (task.dependencyIds.length
                        ? `Waits on ${task.dependencyIds.length} upstream node${task.dependencyIds.length === 1 ? "" : "s"}`
                        : "No dependencies")}
                  </p>
                  <span className="assigned-process">
                    <Bot size={13} />
                    {task.assignedAgentId
                      ? shortId(task.assignedAgentId)
                      : "Unassigned"}
                  </span>
                </article>
              ))}
          </div>
        ))}
      </div>
    </Panel>
  );
}

function AgentProcesses({ snapshot, title }: ComponentProps) {
  if (!snapshot.agents.length)
    return (
      <EmptyPanel
        title={title ?? "Agent processes"}
        icon={<Bot />}
        text="Agent processes appear after the scheduler admits compiled tasks."
      />
    );
  return (
    <Panel>
      <PanelHeading
        eyebrow="Process table"
        title={title ?? "Agent processes"}
        action={
          <span className="panel-count">
            {activeCount(snapshot.agents)} active
          </span>
        }
      />
      <div className="agent-grid">
        {snapshot.agents.map((agent, index) => {
          const addresses = getContextAddresses(agent);
          const grants = getCapabilityGrants(agent);
          return (
            <article className="agent-card" key={agent.id}>
              <header>
                <span className="agent-glyph">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div>
                  <h3>{agent.role || "Agent process"}</h3>
                  <p>{shortId(agent.id)}</p>
                </div>
                <StatePill state={agent.state} />
              </header>
              <p className="agent-objective">
                {agent.objective || "Awaiting process objective"}
              </p>
              <dl>
                <div>
                  <dt>Model</dt>
                  <dd>{modelLabel(agent)}</dd>
                </div>
                <div>
                  <dt>Context</dt>
                  <dd>{addresses.length} pages</dd>
                </div>
                <div>
                  <dt>Grants</dt>
                  <dd>{grants.length}</dd>
                </div>
              </dl>
              <div className="agent-tags">
                {addresses.slice(0, 2).map((address) => (
                  <span key={address}>
                    <MemoryStick size={11} />
                    {compactAddress(address)}
                  </span>
                ))}
                {grants.slice(0, 2).map((grant) => (
                  <span key={grant}>
                    <KeyRound size={11} />
                    {grant}
                  </span>
                ))}
              </div>
            </article>
          );
        })}
      </div>
    </Panel>
  );
}

function ContextAllocationView({ snapshot, title }: ComponentProps) {
  const allocations = snapshot.agents.flatMap((agent) =>
    getContextAddresses(agent).map((address) => ({ address, agent })),
  );
  const pageFaults = snapshot.events.filter((event) =>
    /page.?fault|context\.resolved|memory\.resolved/i.test(event.type),
  );
  if (!allocations.length && !pageFaults.length)
    return (
      <EmptyPanel
        title={title ?? "Semantic allocations"}
        icon={<BrainCircuit />}
        text="Minimal context pages will be mapped to each agent as execution begins."
      />
    );
  return (
    <Panel>
      <PanelHeading
        eyebrow="Semantic MMU"
        title={title ?? "Context allocations"}
        action={<span className="panel-count">{pageFaults.length} faults</span>}
      />
      <div className="memory-map">
        {allocations.slice(0, 12).map(({ address, agent }, index) => (
          <div className="memory-row" key={`${agent.id}-${address}-${index}`}>
            <span className="address-family">
              {address.split("://")[0] || "ctx"}
            </span>
            <code>{address}</code>
            <span>{agent.role || shortId(agent.id)}</span>
          </div>
        ))}
      </div>
      {pageFaults.length ? (
        <div className="page-fault-band">
          <BrainCircuit size={18} />
          <div>
            <strong>Latest semantic page fault resolved</strong>
            <p>{eventSummary(pageFaults[0])}</p>
          </div>
          <time>{formatTime(pageFaults[0].timestamp)}</time>
        </div>
      ) : null}
    </Panel>
  );
}

function ApprovalQueue({
  snapshot,
  title,
  onDecision,
  busy,
  simulation,
}: ComponentProps & {
  onDecision: ManifestRendererProps["onApprovalDecision"];
  busy?: boolean;
  simulation?: boolean;
}) {
  const pending = snapshot.approvals.filter(
    (approval) =>
      canonicalState(approval.status) === "pending" &&
      (!snapshot.goal ||
        !approval.goalId ||
        approval.goalId === snapshot.goal.id),
  );
  if (!pending.length)
    return (
      <EmptyPanel
        title={title ?? "Policy gates"}
        icon={<ShieldCheck />}
        text={
          simulation
            ? "No simulated publication decision is waiting. Phase 1 cannot authorize a real effect."
            : "No consequential action is waiting for your authority."
        }
        success
      />
    );
  return (
    <Panel className="approval-panel">
      <PanelHeading
        eyebrow={simulation ? "Zero-effect simulation" : "Human authority"}
        title={title ?? "Approval requests"}
        action={
          <span className="risk-label">
            <LockKeyhole size={13} />
            {simulation ? "Simulation gate" : "Policy gate"}
          </span>
        }
      />
      <div className="approval-list">
        {pending.map((approval) => (
          <article className="approval-card" key={approval.id}>
            <div className="risk-icon">
              <AlertTriangle size={20} />
            </div>
            <div className="approval-copy">
              <div className="approval-pills">
                <StatePill
                  state={approval.riskClass ?? approval.risk ?? "high"}
                  label={`${humanize(approval.riskClass ?? approval.risk ?? "high")} risk`}
                />
                {approval.actionClass ? (
                  <StatePill state={approval.actionClass} />
                ) : null}
              </div>
              <h3>
                {approval.requestedAction ||
                  approval.action ||
                  approval.capabilityId ||
                  approval.capability ||
                  "Consequential action"}
              </h3>
              <p>
                {approval.reason ||
                  "An agent requires explicit authority before this action can proceed."}
              </p>
              <dl className="approval-evidence">
                <div>
                  <dt>Expected effect</dt>
                  <dd>{approval.expectedEffect || "Effect not described"}</dd>
                </div>
                <div>
                  <dt>Capability</dt>
                  <dd>
                    {approval.capabilityId || approval.capability || "—"}
                    {approval.capabilityVersion
                      ? ` / v${approval.capabilityVersion}`
                      : ""}
                  </dd>
                </div>
                <div>
                  <dt>Goal</dt>
                  <dd>{shortId(approval.goalId)}</dd>
                </div>
                <div>
                  <dt>Reversibility</dt>
                  <dd>
                    {approval.reversible === false
                      ? "Irreversible"
                      : "Reversible"}
                    {approval.rollbackPlan ? ` · ${approval.rollbackPlan}` : ""}
                  </dd>
                </div>
              </dl>
              {approval.inputs && Object.keys(approval.inputs).length ? (
                <details className="approval-inputs">
                  <summary>Inspect action inputs</summary>
                  <dl>
                    {Object.entries(approval.inputs).map(([key, value]) => (
                      <div key={key}>
                        <dt>{humanize(key)}</dt>
                        <dd>{safeValue(value)}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
              ) : null}
              <small>
                Requested by{" "}
                {approval.requestingAgentId || approval.agentId
                  ? shortId(approval.requestingAgentId ?? approval.agentId)
                  : "policy engine"}{" "}
                · {formatDate(approval.createdAt ?? approval.requestedAt)}
              </small>
            </div>
            <div className="approval-actions">
              <button
                className="button button-primary"
                disabled={busy}
                onClick={() => onDecision(approval, "approve")}
              >
                {simulation ? "Simulate approval" : "Approve"}
              </button>
              <button
                className="button button-quiet"
                disabled={busy}
                onClick={() => onDecision(approval, "reject")}
              >
                {simulation ? "Simulate rejection" : "Reject"}
              </button>
            </div>
          </article>
        ))}
      </div>
    </Panel>
  );
}

function ArtifactViewer({ snapshot, title }: ComponentProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected =
    snapshot.artifacts.find((artifact) => artifact.id === selectedId) ??
    snapshot.artifacts[0];
  if (!selected)
    return (
      <EmptyPanel
        title={title ?? "Artifacts"}
        icon={<Archive />}
        text="Verified outputs will be stored and versioned here—not simulated in the interface."
      />
    );
  return (
    <Panel>
      <PanelHeading
        eyebrow="Artifact memory"
        title={title ?? "Artifacts"}
        action={
          <span className="panel-count">
            {snapshot.artifacts.length} objects
          </span>
        }
      />
      <div className="artifact-browser">
        <div
          className="artifact-list"
          role="listbox"
          aria-label="Goal artifacts"
        >
          {snapshot.artifacts.map((artifact) => (
            <button
              role="option"
              aria-selected={selected.id === artifact.id}
              className={selected.id === artifact.id ? "is-selected" : ""}
              onClick={() => setSelectedId(artifact.id)}
              key={artifact.id}
            >
              <ArtifactIcon artifact={artifact} />
              <span>
                <strong>{artifact.name}</strong>
                <small>
                  {artifact.artifactType || artifact.mimeType || "artifact"} · v
                  {artifact.version ?? 1}
                </small>
              </span>
              {artifact.verified ? (
                <CheckCircle2
                  className="verified-icon"
                  size={15}
                  aria-label="Verified"
                />
              ) : null}
            </button>
          ))}
        </div>
        <article className="artifact-preview">
          <header>
            <div>
              <p className="eyebrow">{selected.artifactType || "Artifact"}</p>
              <h3>{selected.name}</h3>
            </div>
            {selected.uri ? (
              <a
                href={safeArtifactUrl(selected.uri)}
                target="_blank"
                rel="noreferrer"
                aria-label={`Open ${selected.name}`}
              >
                <ArrowUpRight size={16} />
              </a>
            ) : null}
          </header>
          <p>
            {selected.summary || "Artifact created by the execution runtime."}
          </p>
          {selected.content ? (
            <pre>{selected.content}</pre>
          ) : (
            <div className="artifact-metadata">
              <span>ID {shortId(selected.id)}</span>
              <span>Created {formatDate(selected.createdAt)}</span>
              <span>
                {selected.verified
                  ? "Verification passed"
                  : "Awaiting verification"}
              </span>
            </div>
          )}
        </article>
      </div>
    </Panel>
  );
}

function VerificationStatus({ snapshot, title }: ComponentProps) {
  const verification = snapshot.verification;
  const status = canonicalState(verification?.status ?? "pending");
  const passed = status === "passed";
  const failed = status === "failed";
  return (
    <Panel className="verification-panel">
      <PanelHeading eyebrow="Outcome gate" title={title ?? "Verification"} />
      <div
        className={`verification-seal ${passed ? "is-passed" : failed ? "is-failed" : ""}`}
      >
        {passed ? (
          <CheckCircle2 size={26} />
        ) : failed ? (
          <AlertTriangle size={26} />
        ) : (
          <CircleDashed size={26} />
        )}
        <div>
          <strong>
            {passed
              ? "Outcome verified"
              : failed
                ? "Verification failed"
                : verification
                  ? humanize(status)
                  : "Awaiting evidence"}
          </strong>
          <span>
            {verification
              ? `${verification.checks.length} deterministic checks`
              : "No verification result recorded"}
          </span>
        </div>
      </div>
      {verification ? (
        <div className="verification-result">
          <p>{verification.summary}</p>
          <ul className="verification-checks">
            {verification.checks.map((check) => (
              <li className={`check-${check.status}`} key={check.id}>
                {check.status === "passed" ? (
                  <CheckCircle2 size={15} />
                ) : check.status === "failed" ? (
                  <AlertTriangle size={15} />
                ) : (
                  <CircleDashed size={15} />
                )}
                <div>
                  <strong>{check.description}</strong>
                  <span>
                    {humanize(check.kind)} · {humanize(check.status)}
                    {check.required ? " · required" : ""}
                  </span>
                  {check.message ? <p>{check.message}</p> : null}
                  {Object.keys(check.evidence).length ? (
                    <small>
                      {Object.entries(check.evidence)
                        .map(
                          ([key, value]) =>
                            `${humanize(key)}: ${safeValue(value)}`,
                        )
                        .join(" · ")}
                    </small>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
          <footer>
            Verifier {verification.verifier.id} ·{" "}
            {humanize(verification.verifier.kind)} ·{" "}
            {formatDate(verification.completedAt ?? verification.startedAt)}
          </footer>
        </div>
      ) : (
        <p className="muted-copy">
          Completion criteria will be evaluated by the kernel before this goal
          can enter a completed state.
        </p>
      )}
    </Panel>
  );
}

function EventTimeline({ snapshot, title }: ComponentProps) {
  if (!snapshot.events.length)
    return (
      <EmptyPanel
        title={title ?? "Event journal"}
        icon={<Clock3 />}
        text="Append-only kernel events will explain every transition."
      />
    );
  return (
    <Panel>
      <PanelHeading
        eyebrow="Append-only journal"
        title={title ?? "Event timeline"}
        action={
          <span className="panel-count">{snapshot.events.length} events</span>
        }
      />
      <ol className="full-timeline">
        {snapshot.events.map((event) => (
          <li key={event.id}>
            <span className="timeline-dot" />
            <time>{formatTime(event.timestamp)}</time>
            <div>
              <strong>{humanize(event.type)}</strong>
              <p>{eventSummary(event)}</p>
            </div>
            <code>{shortId(event.id)}</code>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function MemoryIndex({
  snapshot,
  title,
  onInspect,
}: ComponentProps & { onInspect?: ManifestRendererProps["onInspectMemory"] }) {
  const families = useMemo(
    () =>
      groupBy(
        snapshot.memoryPages,
        (page) =>
          page.address?.split("://")[1]?.split("/")[0] || page.type || "other",
      ),
    [snapshot.memoryPages],
  );
  const [selectedAddress, setSelectedAddress] = useState<string | null>(null);
  const [detail, setDetail] = useState<RawContextPageFullView | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selected =
    snapshot.memoryPages.find((page) => page.address === selectedAddress) ??
    null;

  const inspect = async (address: string) => {
    setSelectedAddress(address);
    setDetail(null);
    setError(null);
    if (!onInspect) return;
    setLoading(true);
    try {
      setDetail(await onInspect(address));
    } catch (inspectError) {
      setError(
        inspectError instanceof Error
          ? inspectError.message
          : "Context access was denied.",
      );
    } finally {
      setLoading(false);
    }
  };

  if (!snapshot.memoryPages.length)
    return (
      <EmptyPanel
        title={title ?? "Semantic memory"}
        icon={<MemoryStick />}
        text="The semantic address space is empty. Context pages appear as goals write durable memory."
      />
    );
  const content = detail?.content.content;
  const contentText =
    typeof content === "string"
      ? content
      : content === undefined
        ? ""
        : JSON.stringify(content, null, 2);
  return (
    <Panel>
      <PanelHeading
        eyebrow="Addressable context"
        title={title ?? "Semantic address space"}
        action={
          <span className="panel-count">
            {snapshot.memoryPages.length} pages
          </span>
        }
      />
      <div className="context-browser">
        <div
          className="context-page-list"
          role="listbox"
          aria-label="Semantic context pages"
        >
          {Object.entries(families).map(([family, pages]) => (
            <section key={family}>
              <header>
                <FolderKanban size={15} />
                <h3>ctx://{family}</h3>
                <span>{pages.length}</span>
              </header>
              {pages.map((page) => (
                <button
                  role="option"
                  aria-selected={selectedAddress === page.address}
                  className={
                    selectedAddress === page.address ? "is-selected" : ""
                  }
                  key={page.address}
                  onClick={() => void inspect(page.address)}
                >
                  <div>
                    <code>{page.address}</code>
                    <StatePill
                      state={page.privacyClassification ?? "internal"}
                    />
                  </div>
                  <p>{page.summary}</p>
                  <small>
                    {humanize(page.type)} · confidence{" "}
                    {Math.round((page.confidence ?? 1) * 100)}% · v
                    {page.version ?? 1}
                  </small>
                </button>
              ))}
            </section>
          ))}
        </div>
        <article className="context-page-detail" aria-live="polite">
          {!selected ? (
            <EmptyState icon={<BrainCircuit />} title="Select a context page">
              Full content is loaded through the policy-enforced Context MMU
              only when you inspect a semantic address.
            </EmptyState>
          ) : (
            <>
              <header>
                <div>
                  <p className="eyebrow">Context page / {selected.type}</p>
                  <h3>{selected.address}</h3>
                </div>
                <StatePill
                  state={selected.privacyClassification ?? "internal"}
                />
              </header>
              <p className="context-summary">{selected.summary}</p>
              {loading ? (
                <div className="context-loading">
                  <span className="loading-orbit" />
                  Resolving smallest useful page through policy…
                </div>
              ) : null}
              {error ? (
                <div className="context-error">
                  <LockKeyhole size={16} />
                  <div>
                    <strong>Context access unavailable</strong>
                    <p>{error}</p>
                  </div>
                </div>
              ) : null}
              {detail ? (
                <>
                  <section className="context-content">
                    <header>
                      <span>Full content</span>
                      <em>
                        {detail.content.encoding} / {detail.content.contentType}
                      </em>
                    </header>
                    <pre>{contentText}</pre>
                  </section>
                  <dl className="context-metadata">
                    <div>
                      <dt>Provenance</dt>
                      <dd>{safeValue(detail.page.provenance)}</dd>
                    </div>
                    <div>
                      <dt>Access policy</dt>
                      <dd>{safeValue(detail.page.accessPolicy)}</dd>
                    </div>
                    <div>
                      <dt>Relationships</dt>
                      <dd>
                        {detail.page.relationships.length
                          ? detail.page.relationships
                              .map(
                                (relationship) =>
                                  `${relationship.type} → ${relationship.targetAddress}`,
                              )
                              .join(" · ")
                          : "None"}
                      </dd>
                    </div>
                    <div>
                      <dt>Integrity</dt>
                      <dd>
                        {detail.page.contentHash} · version{" "}
                        {detail.page.version}
                      </dd>
                    </div>
                    <div>
                      <dt>Timestamps</dt>
                      <dd>
                        Created {formatDate(detail.page.createdAt)} · updated{" "}
                        {formatDate(detail.page.updatedAt)} · accessed{" "}
                        {formatDate(detail.page.lastAccessedAt)}
                      </dd>
                    </div>
                    <div>
                      <dt>Importance</dt>
                      <dd>
                        {Math.round(detail.page.importance * 100)}% · confidence{" "}
                        {Math.round(detail.page.confidence * 100)}%
                      </dd>
                    </div>
                  </dl>
                </>
              ) : null}
            </>
          )}
        </article>
      </div>
    </Panel>
  );
}

function CapabilityIndex({ snapshot, title }: ComponentProps) {
  if (!snapshot.capabilities.length)
    return (
      <EmptyPanel
        title={title ?? "Capability kernel"}
        icon={<KeyRound />}
        text="No capability definitions were returned by the kernel."
      />
    );
  return (
    <Panel>
      <PanelHeading
        eyebrow="Deny by default"
        title={title ?? "Capability kernel"}
        action={
          <span className="panel-count">
            {snapshot.capabilities.length} capabilities
          </span>
        }
      />
      <div className="capability-table">
        <div className="table-head">
          <span>Capability</span>
          <span>Risk class</span>
          <span>Authority</span>
        </div>
        {snapshot.capabilities.map((capability) => (
          <div className="table-row" key={capability.id ?? capability.name}>
            <div>
              <KeyRound size={15} />
              <span>
                <strong>{capability.name}</strong>
                <small>{capability.description || "Kernel capability"}</small>
              </span>
            </div>
            <StatePill state={capability.risk ?? "low"} />
            <span
              className={
                capability.approvalRequired
                  ? "authority-human"
                  : "authority-policy"
              }
            >
              {capability.approvalRequired ? "Human approval" : "Policy grant"}
            </span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function SystemStatus({ snapshot, title }: ComponentProps) {
  const health = snapshot.health;
  const stats = [
    ["Kernel", health?.status ?? "Unavailable", <Orbit key="kernel" />],
    [
      "Journal",
      snapshot.events.length ? "Recording" : "Idle",
      <Layers3 key="journal" />,
    ],
    [
      "Model fabric",
      health?.provider ?? snapshot.models[0]?.provider ?? "Deterministic",
      <Sparkles key="model" />,
    ],
    [
      "Policy gates",
      `${snapshot.approvals.filter((item) => canonicalState(item.status) === "pending").length} pending`,
      <ShieldCheck key="policy" />,
    ],
  ];
  return (
    <Panel>
      <PanelHeading
        eyebrow="Deterministic below · intelligent above"
        title={title ?? "Cognitive kernel"}
      />
      <div className="system-grid">
        {stats.map(([label, value, icon]) => (
          <div key={String(label)}>
            {icon}
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <div className="trust-boundary">
        <Fingerprint size={18} />
        <div>
          <strong>Trusted execution boundary</strong>
          <p>
            {PRODUCT_NAME} interface manifests select from a compiled component
            registry. Model output is rendered as encoded data and never
            executed as component code.
          </p>
        </div>
      </div>
    </Panel>
  );
}

function UntrustedComponent({ spec }: { spec: TrustedComponentSpec }) {
  return (
    <Panel className="blocked-component">
      <LockKeyhole size={22} />
      <div>
        <h2>Component blocked</h2>
        <p>
          <code>{spec.type || "unknown"}</code> is not part of the trusted{" "}
          {PRODUCT_NAME} renderer registry.
        </p>
      </div>
    </Panel>
  );
}

function EmptyPanel({
  title,
  icon,
  text,
  success = false,
}: {
  title: string;
  icon: React.ReactNode;
  text: string;
  success?: boolean;
}) {
  return (
    <Panel>
      <PanelHeading title={title} />
      <EmptyState
        icon={success ? <ShieldCheck /> : icon}
        title={success ? "No gates waiting" : "Nothing mapped yet"}
      >
        {text}
      </EmptyState>
    </Panel>
  );
}

function ArtifactIcon({ artifact }: { artifact: ArtifactView }) {
  const type = `${artifact.artifactType} ${artifact.mimeType}`.toLowerCase();
  const Icon = /code|json|html/.test(type)
    ? Code2
    : /board|task/.test(type)
      ? Blocks
      : FileText;
  return (
    <span className="artifact-icon">
      <Icon size={17} />
    </span>
  );
}

interface ComponentProps {
  snapshot: GoalSnapshot;
  title?: string;
}

function defaultSpan(type: string): string {
  return [
    "goal-overview",
    "agent-processes",
    "memory-index",
    "capability-index",
    "system-status",
  ].includes(type)
    ? "full"
    : ["approval-queue", "verification-status"].includes(type)
      ? "half"
      : "wide";
}

function activeCount(agents: AgentView[]): number {
  return agents.filter((agent) =>
    ["ready", "running", "verifying"].includes(canonicalState(agent.state)),
  ).length;
}

function getContextAddresses(agent: AgentView): string[] {
  const allocation = agent.contextAllocation;
  if (Array.isArray(allocation)) return allocation.map(String);
  if (allocation && Array.isArray(allocation.addresses))
    return allocation.addresses.map(String);
  if (allocation && Array.isArray(allocation.pageReferences))
    return allocation.pageReferences.map((reference) =>
      String(reference.address),
    );
  const raw = agent.context_addresses;
  return Array.isArray(raw) ? raw.map(String) : [];
}

function getCapabilityGrants(agent: AgentView): string[] {
  const grants =
    agent.capabilityGrants ??
    (Array.isArray(agent.capability_grants) ? agent.capability_grants : []);
  return grants.map((grant) =>
    typeof grant === "string"
      ? grant
      : String(
          (grant as CapabilityGrantView).capabilityId ??
            (grant as CapabilityGrantView).capability ??
            "capability",
        ),
  );
}

function modelLabel(agent: AgentView): string {
  const profile = agent.modelProfile ?? agent.model_profile;
  if (typeof profile === "string") return profile;
  if (profile && typeof profile === "object") {
    const record = profile as Record<string, unknown>;
    const model = record.name ?? record.modelId ?? record.id;
    const provider = record.providerId;
    return String(
      model ? `${provider ? `${provider} / ` : ""}${model}` : "Policy selected",
    );
  }
  return "Policy selected";
}

function compactAddress(address: string): string {
  const parts = address.split("/");
  return parts.length > 2 ? `…/${parts.slice(-2).join("/")}` : address;
}

function eventSummary(event: {
  type: string;
  payload: Record<string, unknown>;
}): string {
  for (const key of [
    "message",
    "summary",
    "reason",
    "address",
    "status",
    "artifactName",
    "artifact_name",
  ]) {
    const value = event.payload[key];
    if (typeof value === "string" && value) return value;
  }
  const useful = Object.entries(event.payload)
    .filter(([, value]) =>
      ["string", "number", "boolean"].includes(typeof value),
    )
    .slice(0, 2);
  return useful.length
    ? useful
        .map(([key, value]) => `${humanize(key)}: ${String(value)}`)
        .join(" · ")
    : humanize(event.type);
}

function safeArtifactUrl(uri: string): string {
  return /^(https?:|blob:|data:text\/plain)/i.test(uri) ? uri : "#";
}

function safeValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  )
    return String(value);
  try {
    const encoded = JSON.stringify(value);
    return encoded.length > 240 ? `${encoded.slice(0, 237)}…` : encoded;
  } catch {
    return "Structured value";
  }
}

function computeTaskDepths(
  tasks: Array<{ id: string; dependsOn: string[] }>,
): Map<string, number> {
  const taskIds = new Set(tasks.map((task) => task.id));
  const result = new Map<string, number>();
  const visiting = new Set<string>();
  const visit = (task: { id: string; dependsOn: string[] }): number => {
    if (result.has(task.id)) return result.get(task.id)!;
    if (visiting.has(task.id)) return 0;
    visiting.add(task.id);
    const dependencies = task.dependsOn.filter((id) => taskIds.has(id));
    const depth = dependencies.length
      ? 1 +
        Math.max(
          ...dependencies.map((id) =>
            visit(tasks.find((taskItem) => taskItem.id === id)!),
          ),
        )
      : 0;
    visiting.delete(task.id);
    result.set(task.id, depth);
    return depth;
  };
  tasks.forEach(visit);
  return result;
}

function groupBy<T>(
  items: T[],
  getKey: (item: T) => string,
): Record<string, T[]> {
  return items.reduce<Record<string, T[]>>((groups, item) => {
    const key = getKey(item);
    groups[key] = [...(groups[key] ?? []), item];
    return groups;
  }, {});
}

export { computeTaskDepths };

const trustedActionTypes = new Set([
  "goal.compile",
  "goal.run",
  "goal.cancel",
  "memory.resolve",
  "approval.approve",
  "approval.reject",
  "artifact.open",
  "component.refresh",
]);

function simulationActionLabel(label: string): string {
  return /simulat/i.test(label) ? label : `Simulate: ${label}`;
}

function componentIsVisible(
  spec: TrustedComponentSpec,
  snapshot: GoalSnapshot,
): boolean {
  if (!spec.visibilityRules?.length) return true;
  return spec.visibilityRules.every((rule) => {
    if (rule.source !== "goal") return false;
    const selector = rule.selector.replace(/^\$\.?/, "").replace(/^goal\./, "");
    const value = selector
      .split(".")
      .filter(Boolean)
      .reduce<unknown>((current, key) => {
        return current && typeof current === "object"
          ? (current as Record<string, unknown>)[key]
          : undefined;
      }, snapshot.goal);
    if (rule.operator === "exists")
      return value !== undefined && value !== null;
    if (rule.operator === "equals") return value === rule.value;
    if (rule.operator === "not_equals") return value !== rule.value;
    if (rule.operator === "in")
      return Array.isArray(rule.value) && rule.value.includes(String(value));
    return false;
  });
}

function manifestActionAvailability(
  action: TrustedActionSpec,
  snapshot: GoalSnapshot,
  hasHandler: boolean,
): { enabled: boolean; reason?: string } {
  if (!trustedActionTypes.has(action.type))
    return {
      enabled: false,
      reason: "Action blocked: not in the trusted registry",
    };
  if (!hasHandler)
    return { enabled: false, reason: "No trusted action handler is attached" };
  const goalState = canonicalState(snapshot.goal?.status);
  if (action.type === "goal.run" && goalState !== "compiled")
    return {
      enabled: false,
      reason: "The goal must be compiled before it can run",
    };
  if (action.type === "goal.compile" && goalState !== "draft")
    return { enabled: false, reason: "Only draft goals can be compiled" };
  if (
    action.type === "goal.cancel" &&
    !["scheduled", "running", "awaiting-approval", "verifying"].includes(
      goalState,
    )
  )
    return {
      enabled: false,
      reason: "No active goal process can be cancelled",
    };
  if (
    action.type.startsWith("approval.") &&
    !(
      "approvalId" in action.payload ||
      "approval_id" in action.payload ||
      "id" in action.payload
    )
  )
    return {
      enabled: false,
      reason: "Choose a specific request in the approval queue",
    };
  if (
    action.type === "memory.resolve" &&
    !("address" in action.payload || "semanticQuery" in action.payload)
  )
    return {
      enabled: false,
      reason: "Select a semantic address to resolve context",
    };
  return { enabled: true };
}
