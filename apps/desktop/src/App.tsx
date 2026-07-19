import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  Activity,
  Archive,
  ArrowRight,
  Bot,
  BrainCircuit,
  Boxes,
  Check,
  ChevronDown,
  CircleStop,
  Command,
  Cpu,
  FileCheck2,
  GitBranch,
  Goal,
  KeyRound,
  LayoutGrid,
  LoaderCircle,
  Menu,
  Orbit,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import { api, ApiError, openGoalEventStream } from "./api/client";
import { ManifestRenderer, composeSystemManifest } from "./components/manifest";
import {
  formatTime,
  humanize,
  LoadingBlock,
  Notice,
  shortId,
  StatePill,
  StreamPill,
} from "./components/ui";
import { PRODUCT_NAME } from "./config";
import { WorkspaceManifestValidationError } from "./domain/normalize";
import type {
  ApprovalView,
  GoalSnapshot,
  GoalView,
  JournalEventView,
  TrustedActionSpec,
  WorkspaceView,
} from "./domain/types";
import {
  canonicalState,
  desktopReducer,
  initialDesktopState,
  navigationIds,
  type NavigationId,
} from "./state/desktop";

const navItems: Array<{
  id: NavigationId;
  label: string;
  icon: typeof Goal;
  shortcut?: string;
}> = [
  { id: "goals", label: "Goals", icon: Goal, shortcut: "1" },
  { id: "workspaces", label: "Workspace", icon: LayoutGrid, shortcut: "2" },
  { id: "agents", label: "Agents", icon: Bot, shortcut: "3" },
  { id: "memory", label: "Memory", icon: BrainCircuit, shortcut: "4" },
  { id: "capabilities", label: "Capabilities", icon: KeyRound, shortcut: "5" },
  { id: "approvals", label: "Approvals", icon: ShieldCheck, shortcut: "6" },
  { id: "artifacts", label: "Artifacts", icon: Archive, shortcut: "7" },
  { id: "system", label: "System", icon: Cpu, shortcut: "8" },
];

export function App() {
  const [state, dispatch] = useReducer(desktopReducer, initialDesktopState);
  const [intent, setIntent] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const commandInputRef = useRef<HTMLInputElement>(null);
  const refreshTimer = useRef<number | null>(null);
  const approvalsRef = useRef(state.approvals);
  const memoryPagesRef = useRef(state.memoryPages);
  const loadedGoalRef = useRef<string | null>(null);

  useEffect(() => {
    approvalsRef.current = state.approvals;
  }, [state.approvals]);

  useEffect(() => {
    memoryPagesRef.current = state.memoryPages;
  }, [state.memoryPages]);

  const selectedGoal = useMemo(
    () => state.goals.find((goal) => goal.id === state.selectedGoalId) ?? null,
    [state.goals, state.selectedGoalId],
  );
  const phase1Alpha =
    api.isNativeAlpha || hasZeroEffectHealthMetadata(state.health);

  const snapshot: GoalSnapshot = useMemo(
    () => ({
      goal: selectedGoal,
      tasks: state.tasks,
      agents: state.agents,
      artifacts: state.artifacts,
      approvals: state.approvals,
      memoryPages: state.memoryPages,
      capabilities: state.capabilities,
      models: state.models,
      workspace: state.workspace,
      events: state.events,
      health: state.health,
      verification: state.verification,
    }),
    [selectedGoal, state],
  );

  const loadGoal = useCallback(async (goalId: string, quiet = false) => {
    if (!quiet) dispatch({ type: "busy", busy: "boot" });
    try {
      const [
        detail,
        tasks,
        agents,
        artifacts,
        workspace,
        events,
        approvals,
        memoryPages,
      ] = await Promise.all([
        api.getGoalDetail(goalId),
        withFallback(api.listTasks(goalId), []),
        withFallback(api.listAgents(goalId), []),
        withFallback(api.listArtifacts(goalId), []),
        optionalWorkspace(goalId),
        withFallback(api.listGoalEvents(goalId), []),
        withFallback(api.listApprovals(), approvalsRef.current),
        withFallback(api.listMemoryPages(), memoryPagesRef.current),
      ]);
      const { goal, verification } = detail;
      if (quiet) {
        dispatch({ type: "goal-upserted", goal });
        dispatch({
          type: "resources-refreshed",
          tasks,
          agents,
          artifacts,
          approvals,
          workspace,
          memoryPages,
          events,
          verification,
        });
      } else {
        dispatch({
          type: "goal-loaded",
          goal,
          tasks,
          agents,
          artifacts,
          workspace,
          events,
          verification,
        });
        dispatch({
          type: "resources-refreshed",
          tasks,
          agents,
          artifacts,
          approvals,
          workspace,
          memoryPages,
          events,
          verification,
        });
      }
      dispatch({ type: "busy", busy: null });
    } catch (error) {
      dispatch({ type: "error", message: errorMessage(error) });
    }
  }, []);

  useEffect(() => {
    let alive = true;
    const boot = async () => {
      let bootError: string | null = null;
      const goals = await api.listGoals().catch((error) => {
        bootError = errorMessage(error);
        return [];
      });
      const [approvals, memoryPages, capabilities, models, health] =
        await Promise.all([
          withFallback(api.listApprovals(), []),
          withFallback(api.listMemoryPages(), []),
          withFallback(api.listCapabilities(), []),
          withFallback(api.listModels(), []),
          withFallback(api.getHealth(), null),
        ]);
      if (!alive) return;
      dispatch({
        type: "booted",
        payload: {
          goals,
          approvals,
          memoryPages,
          capabilities,
          models,
          health,
        },
      });
      if (bootError) dispatch({ type: "error", message: bootError });
    };
    void boot();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (
      state.selectedGoalId &&
      loadedGoalRef.current !== state.selectedGoalId &&
      state.busy !== "boot"
    ) {
      loadedGoalRef.current = state.selectedGoalId;
      void loadGoal(state.selectedGoalId);
    }
  }, [loadGoal, state.busy, state.selectedGoalId]);

  useEffect(() => {
    if (!state.selectedGoalId) return;
    const goalId = state.selectedGoalId;
    const close = openGoalEventStream(api.eventUrl(goalId), {
      onStatus: (status) => dispatch({ type: "stream-status", status }),
      onEvent: (event) => {
        dispatch({ type: "event-received", event });
        if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
        refreshTimer.current = window.setTimeout(
          () => void loadGoal(goalId, true),
          350,
        );
      },
      onFallbackRefresh: () => loadGoal(goalId, true),
    });
    return () => {
      close();
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    };
  }, [loadGoal, state.selectedGoalId]);

  useEffect(() => {
    const handleKeyboard = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        commandInputRef.current?.focus();
        commandInputRef.current?.select();
      }
      if ((event.metaKey || event.ctrlKey) && event.key === "/") {
        event.preventDefault();
        dispatch({ type: "command-open", open: true });
      }
      if (event.key === "Escape") {
        dispatch({ type: "command-open", open: false });
        setMobileNavOpen(false);
      }
      if (event.altKey && /^[1-8]$/.test(event.key)) {
        const view = navigationIds[Number(event.key) - 1];
        if (view) dispatch({ type: "view-selected", view });
      }
    };
    window.addEventListener("keydown", handleKeyboard);
    return () => window.removeEventListener("keydown", handleKeyboard);
  }, []);

  const createGoal = async () => {
    const cleanIntent = intent.trim();
    if (!cleanIntent) {
      commandInputRef.current?.focus();
      return;
    }
    dispatch({ type: "busy", busy: "create" });
    dispatch({ type: "error", message: null });
    try {
      const created = await api.createGoal({ intent: cleanIntent });
      loadedGoalRef.current = created.id;
      dispatch({ type: "goal-upserted", goal: created });
      dispatch({ type: "view-selected", view: "goals" });
      setIntent("");
      dispatch({ type: "busy", busy: "compile" });
      const compiled = await api.compileGoal(created.id);
      dispatch({ type: "goal-upserted", goal: compiled });
      await loadGoal(compiled.id, true);
      dispatch({ type: "busy", busy: "run" });
      const running = await api.runGoal(compiled.id);
      dispatch({ type: "goal-upserted", goal: running });
      dispatch({ type: "view-selected", view: "workspaces" });
      await loadGoal(running.id, true);
      dispatch({ type: "busy", busy: null });
    } catch (error) {
      dispatch({ type: "error", message: errorMessage(error) });
    }
  };

  const startDemo = async () => {
    dispatch({ type: "busy", busy: "create" });
    dispatch({ type: "error", message: null });
    try {
      const goal = await api.startDemo();
      loadedGoalRef.current = goal.id;
      dispatch({ type: "goal-upserted", goal });
      dispatch({ type: "view-selected", view: "workspaces" });
      await loadGoal(goal.id, true);
      dispatch({ type: "busy", busy: null });
    } catch (error) {
      dispatch({ type: "error", message: errorMessage(error) });
    }
  };

  const transitionGoal = async (action: "compile" | "run" | "cancel") => {
    if (!selectedGoal) return;
    dispatch({ type: "busy", busy: action });
    dispatch({ type: "error", message: null });
    try {
      const goal =
        action === "compile"
          ? await api.compileGoal(selectedGoal.id)
          : action === "run"
            ? await api.runGoal(selectedGoal.id)
            : await api.cancelGoal(selectedGoal.id);
      dispatch({ type: "goal-upserted", goal });
      await loadGoal(goal.id, true);
      if (action === "run")
        dispatch({ type: "view-selected", view: "workspaces" });
      dispatch({ type: "busy", busy: null });
    } catch (error) {
      dispatch({ type: "error", message: errorMessage(error) });
    }
  };

  const decideApproval = async (
    approval: ApprovalView,
    decision: "approve" | "reject",
  ) => {
    dispatch({ type: "busy", busy: "approval" });
    try {
      const resolved = await api[decision === "approve" ? "approve" : "reject"](
        approval.id,
      );
      dispatch({ type: "approval-resolved", approval: resolved });
      if (selectedGoal) await loadGoal(selectedGoal.id, true);
      dispatch({ type: "busy", busy: null });
    } catch (error) {
      dispatch({ type: "error", message: errorMessage(error) });
    }
  };

  const selectView = (view: NavigationId) => {
    dispatch({ type: "view-selected", view });
    setMobileNavOpen(false);
  };

  const runManifestAction = (action: TrustedActionSpec) => {
    if (action.requiresConfirmation && !window.confirm(action.label)) return;
    if (
      action.type === "goal.compile" ||
      action.type === "goal.run" ||
      action.type === "goal.cancel"
    ) {
      void transitionGoal(
        action.type.split(".")[1] as "compile" | "run" | "cancel",
      );
      return;
    }
    if (
      action.type === "approval.approve" ||
      action.type === "approval.reject"
    ) {
      const approvalId = String(
        action.payload.approvalId ??
          action.payload.approval_id ??
          action.payload.id ??
          "",
      );
      const approval = state.approvals.find((item) => item.id === approvalId);
      if (approval)
        void decideApproval(
          approval,
          action.type.endsWith("approve") ? "approve" : "reject",
        );
      return;
    }
    if (action.type === "memory.resolve") {
      const goalId = String(action.payload.goalId ?? selectedGoal?.id ?? "");
      const agentId = String(
        action.payload.agentId ?? state.agents[0]?.id ?? "",
      );
      const address =
        typeof action.payload.address === "string"
          ? action.payload.address
          : undefined;
      const semanticQuery =
        typeof action.payload.semanticQuery === "string"
          ? action.payload.semanticQuery
          : undefined;
      if (!goalId || !agentId || (!address && !semanticQuery)) {
        dispatch({
          type: "error",
          message:
            "The manifest memory action is missing a goal, agent, or context query.",
        });
        return;
      }
      void api
        .resolveMemory({
          goalId,
          agentId,
          ...(address ? { address } : { semanticQuery }),
          limit: 5,
          purpose: String(
            action.payload.purpose ?? "User-requested context inspection",
          ),
        })
        .then(async () => {
          dispatch({
            type: "memory-refreshed",
            pages: await api.listMemoryPages(),
          });
          if (state.selectedGoalId) await loadGoal(state.selectedGoalId, true);
        })
        .catch((error) =>
          dispatch({ type: "error", message: errorMessage(error) }),
        );
      return;
    }
    if (action.type === "artifact.open") {
      selectView("artifacts");
      return;
    }
    if (action.type === "component.refresh" && state.selectedGoalId)
      void loadGoal(state.selectedGoalId);
  };

  const inspectMemoryPage = async (address: string) => {
    if (!selectedGoal)
      throw new Error(
        "Select a goal before inspecting protected context content.",
      );
    const owningAgent =
      state.agents.find((agent) =>
        agentContextAddresses(agent.contextAllocation).includes(address),
      ) ?? state.agents[0];
    if (!owningAgent)
      throw new Error(
        "No goal agent is available to authorize this context read.",
      );
    return api.getMemoryPage(address, {
      goalId: selectedGoal.id,
      agentId: owningAgent.id,
      purpose: "user_inspection",
    });
  };

  const suppliedManifest = state.workspace?.components.length
    ? state.workspace
    : null;
  const activeManifest: WorkspaceView =
    state.view === "workspaces" && suppliedManifest
      ? suppliedManifest
      : composeSystemManifest(state.view, Boolean(selectedGoal));
  const pendingApprovals = state.approvals.filter(
    (approval) => canonicalState(approval.status) === "pending",
  ).length;
  const runningAgents = state.agents.filter((agent) =>
    ["running", "ready", "verifying"].includes(canonicalState(agent.state)),
  ).length;

  return (
    <div
      className={`os-shell ${state.inspectorOpen ? "" : "inspector-collapsed"}`}
    >
      <a className="skip-link" href="#workspace-canvas">
        Skip to workspace
      </a>
      <header className="command-deck">
        <button
          className="mobile-menu"
          aria-label="Open system navigation"
          aria-expanded={mobileNavOpen}
          onClick={() => setMobileNavOpen((open) => !open)}
        >
          <Menu size={19} />
        </button>
        <div className="command-mark" aria-hidden="true">
          <Command size={16} />
        </div>
        <form
          className="goal-command"
          onSubmit={(event) => {
            event.preventDefault();
            void createGoal();
          }}
        >
          <label htmlFor="goal-command">Declare a new goal</label>
          <input
            ref={commandInputRef}
            id="goal-command"
            value={intent}
            onChange={(event) => setIntent(event.target.value)}
            placeholder="Describe the outcome you want to exist…"
            autoComplete="off"
          />
          <kbd>⌘ K</kbd>
          <button
            type="submit"
            className="command-submit"
            disabled={Boolean(state.busy) || !intent.trim()}
          >
            {state.busy === "create" ? (
              <LoaderCircle className="spin" size={16} />
            ) : (
              <ArrowRight size={16} />
            )}
            <span>Create &amp; run</span>
          </button>
        </form>
        <button
          className="icon-button inspector-toggle"
          aria-label={
            state.inspectorOpen
              ? "Hide activity inspector"
              : "Show activity inspector"
          }
          onClick={() => dispatch({ type: "toggle-inspector" })}
        >
          {state.inspectorOpen ? (
            <PanelRightClose size={18} />
          ) : (
            <PanelRightOpen size={18} />
          )}
        </button>
      </header>

      <Navigation
        state={state}
        selectedGoal={selectedGoal}
        open={mobileNavOpen}
        pendingApprovals={pendingApprovals}
        onSelect={selectView}
        onSelectGoal={(goalId) => {
          dispatch({ type: "select-goal", goalId });
          setMobileNavOpen(false);
        }}
      />

      <main className="workspace" id="workspace-canvas" tabIndex={-1}>
        {state.error ? (
          <div className="workspace-error">
            <Notice tone="error" title="Kernel link interrupted">
              {state.error}
            </Notice>
            <button
              aria-label="Dismiss error"
              onClick={() => dispatch({ type: "error", message: null })}
            >
              <X size={15} />
            </button>
          </div>
        ) : null}
        <header className="canvas-heading">
          <div>
            <p className="eyebrow">
              {PRODUCT_NAME} / {humanize(state.view)}
            </p>
            <h1>{canvasTitle(state.view, selectedGoal, activeManifest)}</h1>
            <p>{canvasDescription(state.view, selectedGoal, activeManifest)}</p>
          </div>
          <div className="canvas-actions">
            {selectedGoal ? (
              <GoalControls
                goal={selectedGoal}
                busy={state.busy}
                simulation={phase1Alpha}
                onAction={(action) => void transitionGoal(action)}
              />
            ) : null}
            <button
              className="icon-button"
              aria-label="Refresh workspace"
              onClick={() =>
                state.selectedGoalId && void loadGoal(state.selectedGoalId)
              }
              disabled={!state.selectedGoalId || Boolean(state.busy)}
            >
              <RefreshCw
                size={16}
                className={state.busy === "boot" ? "spin" : ""}
              />
            </button>
          </div>
        </header>

        {state.busy === "boot" ? (
          <LoadingBlock label="Attaching to the cognitive kernel" />
        ) : !selectedGoal &&
          ["goals", "workspaces", "agents", "approvals", "artifacts"].includes(
            state.view,
          ) ? (
          <GoalGenesis
            intent={intent}
            onChange={setIntent}
            onUseDemo={() => {
              void startDemo();
            }}
            onCreate={() => void createGoal()}
            busy={state.busy === "create"}
          />
        ) : (
          <ManifestRenderer
            manifest={activeManifest}
            snapshot={snapshot}
            onApprovalDecision={(approval, decision) =>
              void decideApproval(approval, decision)
            }
            onManifestAction={runManifestAction}
            onInspectMemory={inspectMemoryPage}
            approvalBusy={state.busy === "approval"}
            approvalSimulation={phase1Alpha}
          />
        )}
      </main>

      {state.inspectorOpen ? (
        <ActivityInspector
          events={state.events}
          goal={selectedGoal}
          workspace={state.workspace}
          onClose={() => dispatch({ type: "toggle-inspector" })}
        />
      ) : null}

      <footer className="status-dock">
        <div>
          <span
            className={`health-light health-${canonicalState(state.health?.status ?? "offline")}`}
          />
          Kernel {humanize(state.health?.status ?? "offline")}
        </div>
        <StreamPill status={state.streamStatus} />
        <div>
          <Bot size={13} />
          {runningAgents} active agent{runningAgents === 1 ? "" : "s"}
        </div>
        <div>
          <Sparkles size={13} />
          {modelName(state.models, selectedGoal)}
        </div>
        {phase1Alpha ? (
          <div className="status-alpha" role="status">
            Phase 1 Alpha · deterministic zero-effect · non-authoritative state
          </div>
        ) : null}
        <div className="status-spacer" />
        <div className="status-trust">
          <ShieldCheck size={13} />
          Trusted manifest renderer
        </div>
      </footer>

      {state.commandOpen ? (
        <CommandPalette
          activeView={state.view}
          onClose={() => dispatch({ type: "command-open", open: false })}
          onSelect={selectView}
        />
      ) : null}
    </div>
  );
}

function Navigation({
  state,
  selectedGoal,
  open,
  pendingApprovals,
  onSelect,
  onSelectGoal,
}: {
  state: typeof initialDesktopState;
  selectedGoal: GoalView | null;
  open: boolean;
  pendingApprovals: number;
  onSelect: (view: NavigationId) => void;
  onSelectGoal: (id: string) => void;
}) {
  return (
    <aside
      className={`system-nav ${open ? "is-open" : ""}`}
      aria-label="System navigation"
    >
      <div className="brand-lockup">
        <div className="brand-orbit">
          <span />
        </div>
        <div>
          <strong>{PRODUCT_NAME}</strong>
          <small>Cognitive runtime</small>
        </div>
      </div>
      <nav>
        {navItems.map((item) => {
          const Icon = item.icon;
          const badge =
            item.id === "approvals" && pendingApprovals
              ? pendingApprovals
              : null;
          return (
            <button
              key={item.id}
              className={state.view === item.id ? "is-active" : ""}
              aria-current={state.view === item.id ? "page" : undefined}
              onClick={() => onSelect(item.id)}
            >
              <Icon size={17} />
              <span>{item.label}</span>
              {badge ? <em>{badge}</em> : <kbd>⌥{item.shortcut}</kbd>}
            </button>
          );
        })}
      </nav>
      {state.goals.length ? (
        <div className="goal-switcher">
          <label htmlFor="active-goal">Active goal process</label>
          <div>
            <select
              id="active-goal"
              value={selectedGoal?.id ?? ""}
              onChange={(event) => onSelectGoal(event.target.value)}
            >
              {state.goals.map((goal) => (
                <option value={goal.id} key={goal.id}>
                  {goal.userIntent.slice(0, 50)}
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </div>
          {selectedGoal ? (
            <span>
              <StatePill state={selectedGoal.status} />
              <small>{shortId(selectedGoal.id)}</small>
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="nav-footer">
        <span className="substrate-mark">
          <Boxes size={15} />
        </span>
        <div>
          <strong>Local substrate</strong>
          <small>Policy-enforced runtime</small>
        </div>
      </div>
    </aside>
  );
}

function GoalControls({
  goal,
  busy,
  simulation,
  onAction,
}: {
  goal: GoalView;
  busy: string | null;
  simulation: boolean;
  onAction: (action: "compile" | "run" | "cancel") => void;
}) {
  const status = canonicalState(goal.status);
  if (status === "draft")
    return (
      <button
        className="button button-primary"
        disabled={Boolean(busy)}
        onClick={() => onAction("compile")}
      >
        {busy === "compile" ? (
          <LoaderCircle className="spin" size={15} />
        ) : (
          <GitBranch size={15} />
        )}
        {simulation ? "Compile simulation" : "Compile goal"}
      </button>
    );
  if (status === "compiled")
    return (
      <button
        className="button button-primary"
        disabled={Boolean(busy)}
        onClick={() => onAction("run")}
      >
        {busy === "run" ? (
          <LoaderCircle className="spin" size={15} />
        ) : (
          <Play size={15} />
        )}
        {simulation ? "Run deterministic simulation" : "Run process"}
      </button>
    );
  if (
    [
      "running",
      "queued",
      "scheduled",
      "waiting-approval",
      "awaiting-approval",
      "verifying",
    ].includes(status)
  )
    return (
      <button
        className="button button-danger"
        disabled={Boolean(busy)}
        onClick={() => onAction("cancel")}
      >
        <CircleStop size={15} />
        {simulation ? "Cancel simulation" : "Cancel process"}
      </button>
    );
  return <StatePill state={goal.status} />;
}

function GoalGenesis({
  intent,
  onChange,
  onUseDemo,
  onCreate,
  busy,
}: {
  intent: string;
  onChange: (value: string) => void;
  onUseDemo: () => void;
  onCreate: () => void;
  busy: boolean;
}) {
  return (
    <section className="goal-genesis">
      <div className="genesis-visual" aria-hidden="true">
        <span className="orbit-ring ring-one" />
        <span className="orbit-ring ring-two" />
        <span className="orbit-ring ring-three" />
        <div className="genesis-core">
          <Orbit size={28} />
        </div>
        <span className="signal signal-one" />
        <span className="signal signal-two" />
        <span className="signal signal-three" />
      </div>
      <div className="genesis-copy">
        <p className="eyebrow">Goal process / new</p>
        <h2>
          What should exist
          <br />
          when this process ends?
        </h2>
        <p>
          Describe an outcome. The kernel will compile it into a typed contract,
          dependency graph, semantic context, permissions, and a verifiable
          workspace.
        </p>
      </div>
      <div className="genesis-composer">
        <label htmlFor="genesis-intent">Intent</label>
        <textarea
          id="genesis-intent"
          value={intent}
          onChange={(event) => onChange(event.target.value)}
          placeholder="For example: prepare a verified launch plan for…"
          rows={4}
        />
        <div>
          <button className="demo-prompt" type="button" onClick={onUseDemo}>
            <Zap size={14} />
            Run milestone simulation
          </button>
          <span>{intent.length} characters</span>
          <button
            className="button button-primary"
            disabled={busy || !intent.trim()}
            onClick={onCreate}
          >
            {busy ? (
              <LoaderCircle className="spin" size={15} />
            ) : (
              <Plus size={15} />
            )}
            Start goal process
          </button>
        </div>
      </div>
      <ol className="genesis-stages">
        <li>
          <span>01</span>
          <strong>Compile</strong>
          <small>Intent → typed contract</small>
        </li>
        <li>
          <span>02</span>
          <strong>Allocate</strong>
          <small>Agents + semantic pages</small>
        </li>
        <li>
          <span>03</span>
          <strong>Execute</strong>
          <small>Policy-gated capability work</small>
        </li>
        <li>
          <span>04</span>
          <strong>Verify</strong>
          <small>Evidence → outcome</small>
        </li>
      </ol>
    </section>
  );
}

function ActivityInspector({
  events,
  goal,
  workspace,
  onClose,
}: {
  events: JournalEventView[];
  goal: GoalView | null;
  workspace: WorkspaceView | null;
  onClose: () => void;
}) {
  return (
    <aside className="activity-inspector" aria-label="Activity inspector">
      <header>
        <div>
          <p className="eyebrow">Live kernel journal</p>
          <h2>Signal stream</h2>
        </div>
        <button
          className="icon-button"
          aria-label="Close activity inspector"
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </header>
      <div className="inspector-scope">
        <Activity size={15} />
        <span>{goal ? `Goal ${shortId(goal.id)}` : "System scope"}</span>
        {workspace?.version ? <em>Manifest v{workspace.version}</em> : null}
      </div>
      {events.length ? (
        <ol className="activity-list">
          {events.slice(0, 40).map((event, index) => (
            <li key={event.id}>
              <span className={`event-glyph event-${eventTone(event.type)}`}>
                {eventIcon(event.type)}
              </span>
              <div>
                <strong>{humanize(event.type)}</strong>
                <p>{eventSummary(event)}</p>
                <span>
                  <time>{formatTime(event.timestamp)}</time>
                  {event.agentId ? (
                    <small>Agent {shortId(event.agentId)}</small>
                  ) : null}
                </span>
              </div>
              {index === 0 ? <em>latest</em> : null}
            </li>
          ))}
        </ol>
      ) : (
        <div className="inspector-empty">
          <Activity size={25} />
          <h3>Listening for signals</h3>
          <p>
            Agent transitions, page faults, approvals, artifacts, and
            verification events will stream here.
          </p>
        </div>
      )}
      <div className="inspector-legend">
        <span>
          <i className="tone-process" />
          Process
        </span>
        <span>
          <i className="tone-memory" />
          Memory
        </span>
        <span>
          <i className="tone-policy" />
          Policy
        </span>
      </div>
    </aside>
  );
}

function CommandPalette({
  activeView,
  onClose,
  onSelect,
}: {
  activeView: NavigationId;
  onClose: () => void;
  onSelect: (view: NavigationId) => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = navItems.filter((item) =>
    item.label.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <div
      className="palette-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <section
        className="command-palette"
        role="dialog"
        aria-modal="true"
        aria-label={`Navigate ${PRODUCT_NAME}`}
      >
        <header>
          <Search size={17} />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Go to a system surface…"
          />
          <kbd>esc</kbd>
        </header>
        <div>
          {filtered.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                className={activeView === item.id ? "is-active" : ""}
                onClick={() => onSelect(item.id)}
              >
                <Icon size={16} />
                <span>{item.label}</span>
                <kbd>⌥{item.shortcut}</kbd>
                {activeView === item.id ? <Check size={15} /> : null}
              </button>
            );
          })}
        </div>
        <footer>
          <Command size={13} />
          System command palette
        </footer>
      </section>
    </div>
  );
}

function canvasTitle(
  view: NavigationId,
  goal: GoalView | null,
  manifest: WorkspaceView,
): string {
  if (view === "workspaces" && manifest.title) return manifest.title;
  if (view === "goals" && goal) return "Goal control plane";
  return {
    goals: "Initialize a goal process",
    workspaces: "Dynamic workspace",
    agents: "Agent process field",
    memory: "Semantic virtual memory",
    capabilities: "Capability kernel",
    approvals: "Human authority queue",
    artifacts: "Verified artifact memory",
    system: "System observatory",
  }[view];
}

function canvasDescription(
  view: NavigationId,
  goal: GoalView | null,
  manifest: WorkspaceView,
): string {
  if (view === "workspaces" && manifest.description)
    return manifest.description;
  if (goal) return `Process ${shortId(goal.id)} · ${humanize(goal.status)}`;
  return "Declare intent to begin a traceable, policy-governed execution.";
}

function eventSummary(event: JournalEventView): string {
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
  return (
    Object.entries(event.payload)
      .filter(([, value]) =>
        ["string", "number", "boolean"].includes(typeof value),
      )
      .slice(0, 2)
      .map(([key, value]) => `${humanize(key)}: ${String(value)}`)
      .join(" · ") || "State transition recorded by the kernel."
  );
}

function eventTone(type: string): string {
  if (/memory|context|page.?fault/i.test(type)) return "memory";
  if (/approval|policy|capability/i.test(type)) return "policy";
  if (/artifact|verification/i.test(type)) return "artifact";
  return "process";
}

function eventIcon(type: string) {
  if (/memory|context|page.?fault/i.test(type))
    return <BrainCircuit size={14} />;
  if (/approval|policy|capability/i.test(type))
    return <ShieldCheck size={14} />;
  if (/artifact|verification/i.test(type)) return <FileCheck2 size={14} />;
  return <GitBranch size={14} />;
}

function modelName(
  models: Array<{ name: string }>,
  goal: GoalView | null,
): string {
  const policy = goal?.preferredModelPolicy;
  if (typeof policy === "string") return policy;
  if (policy && typeof policy === "object") {
    const name = policy.profile ?? policy.name;
    if (name) return String(name);
  }
  return models[0]?.name ?? "Deterministic policy";
}

function hasZeroEffectHealthMetadata(health: GoalSnapshot["health"]): boolean {
  const metadata = health?.metadata as Record<string, unknown> | undefined;
  return Boolean(
    metadata &&
    typeof metadata === "object" &&
    metadata.authority === "none" &&
    metadata.effects === "disabled",
  );
}

function agentContextAddresses(allocation: unknown): string[] {
  if (Array.isArray(allocation)) return allocation.map(String);
  if (!allocation || typeof allocation !== "object") return [];
  const record = allocation as Record<string, unknown>;
  if (Array.isArray(record.addresses)) return record.addresses.map(String);
  if (Array.isArray(record.pageReferences))
    return record.pageReferences
      .map((reference) => {
        return reference && typeof reference === "object"
          ? String((reference as Record<string, unknown>).address ?? "")
          : "";
      })
      .filter(Boolean);
  return [];
}

async function withFallback<T>(promise: Promise<T>, fallback: T): Promise<T> {
  try {
    return await promise;
  } catch {
    return fallback;
  }
}

async function optionalWorkspace(
  goalId: string,
): Promise<WorkspaceView | null> {
  try {
    return await api.getWorkspace(goalId);
  } catch (error) {
    if (error instanceof WorkspaceManifestValidationError) throw error;
    return null;
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError)
    return `${error.message}${error.requestId ? ` · Request ${error.requestId}` : ""}`;
  if (error instanceof Error) return error.message;
  return "The cognitive kernel could not complete the request.";
}
