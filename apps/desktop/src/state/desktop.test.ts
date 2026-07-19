import {
  canonicalState,
  desktopReducer,
  goalProgress,
  initialDesktopState,
  nextGoalAction,
} from "./desktop";
import type { GoalView, JournalEventView } from "../domain/types";

const goal = (status: string): GoalView => ({
  id: "goal-test",
  userIntent: "Prepare a verified launch plan",
  desiredOutcomes: [],
  constraints: [],
  completionCriteria: [],
  status,
  createdAt: "2026-07-19T00:00:00.000Z",
  updatedAt: "2026-07-19T00:00:00.000Z",
});

const event = (id: string, timestamp: string): JournalEventView => ({
  id,
  type: "agent.state_changed",
  timestamp,
  payload: {},
});

describe("desktop state", () => {
  it("derives safe lifecycle actions from canonical and wire state spellings", () => {
    expect(nextGoalAction(null)).toBe("create");
    expect(nextGoalAction(goal("draft"))).toBe("compile");
    expect(nextGoalAction(goal("compiled"))).toBe("run");
    expect(nextGoalAction(goal("awaiting_approval"))).toBe("cancel");
    expect(canonicalState("waitingApproval")).toBe("waiting-approval");
    expect(goalProgress("completed")).toBe(100);
  });

  it("deduplicates streamed events and keeps newest journal entries first", () => {
    const older = event("evt-old", "2026-07-19T00:00:01.000Z");
    const newer = event("evt-new", "2026-07-19T00:00:02.000Z");
    let state = desktopReducer(initialDesktopState, {
      type: "event-received",
      event: older,
    });
    state = desktopReducer(state, { type: "event-received", event: newer });
    state = desktopReducer(state, { type: "event-received", event: newer });
    expect(state.events.map((item) => item.id)).toEqual(["evt-new", "evt-old"]);
  });

  it("clears goal-scoped resources when switching processes", () => {
    const populated = {
      ...initialDesktopState,
      selectedGoalId: "goal-a",
      events: [event("one", "2026-07-19T00:00:00.000Z")],
    };
    const state = desktopReducer(populated, {
      type: "select-goal",
      goalId: "goal-b",
    });
    expect(state.selectedGoalId).toBe("goal-b");
    expect(state.events).toEqual([]);
    expect(state.workspace).toBeNull();
  });
});
