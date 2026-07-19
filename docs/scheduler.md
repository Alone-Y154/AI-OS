# Scheduler behavior

The scheduler treats every compiled task as a node in a persisted directed acyclic graph. A task becomes ready only when each dependency is completed. Independent ready tasks may run concurrently within goal and per-agent model/time/token/cost limits and the requested concurrency cap.

Compilation creates an `AgentProcess` for each milestone task. At run time the scheduler activates those persisted processes, uses their provider/model profiles, resolves allocated context, checks explicit capability grants, and records checkpoints around model work. Agent and task transitions are independently validated and journaled.

Execution is cooperative and cancellation-aware. Provider failures have bounded retries with persisted attempt numbers, and every attempt consumes goal and agent request budget. Policy denial, invalid state, failed verification, and exhausted budget are terminal or explicitly blocked outcomes rather than silent retries. Recoverability classification is still coarse, and a provider failure may be billable even when it returns no usage metadata.

An approval-producing capability transitions the requesting task/agent and goal to `awaiting_approval`. A decision resumes the exact paused work from its checkpoint. The scheduler never treats a model statement as approval. Once all required tasks are terminal-successful it transitions agents through verification and hands the goal to the verifier. Only a passing verification record permits `goal.completed`.

The deterministic demonstration deliberately schedules product-brief and implementation-outline work independently after research, then joins them for workspace composition and publication policy evaluation.
