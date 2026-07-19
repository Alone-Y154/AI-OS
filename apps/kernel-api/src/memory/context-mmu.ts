import type {
  ContextAccessRecord,
  AgentProcess,
  ContextAllocation,
  ContextPage,
  ContextPageFault,
  ContextPageView,
  MemoryResolveRequest,
  MemoryResolveResponse,
} from "@aether-os/contracts";
import { KernelError, notFound } from "../errors.js";
import { EventJournal } from "../events/journal.js";
import { KernelStore } from "../persistence/store.js";
import { id, now, sha256 } from "../util.js";

function matchesStructuredFilter(candidate: unknown, filter: unknown): boolean {
  if (Array.isArray(filter)) {
    return (
      Array.isArray(candidate) &&
      candidate.length === filter.length &&
      filter.every((entry, index) =>
        matchesStructuredFilter(candidate[index], entry),
      )
    );
  }
  if (filter && typeof filter === "object") {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate))
      return false;
    const record = candidate as Record<string, unknown>;
    return Object.entries(filter).every(([key, value]) =>
      matchesStructuredFilter(record[key], value),
    );
  }
  return Object.is(candidate, filter);
}
import { CapabilityKernel } from "../capabilities/capabilities.js";

export type MemoryResolution = MemoryResolveResponse;

export interface CreateContextPageInput {
  address: string;
  type: ContextPage["type"];
  summary: string;
  content: string;
  goalId: string;
  createdBy: string;
  sourceType?: ContextPage["provenance"]["sourceType"];
  sourceId?: string;
  privacyClassification?: ContextPage["privacyClassification"];
  importance?: number;
  confidence?: number;
  allowedAgentIds?: string[];
  providerUse?: ContextPage["accessPolicy"]["providerUse"];
}

export class ContextMmu {
  constructor(
    private readonly store: KernelStore,
    private readonly capabilities: CapabilityKernel,
    private readonly journal: EventJournal,
  ) {}

  createPage(input: CreateContextPageInput): ContextPage {
    const timestamp = now();
    const existing = this.store.getContextPage<ContextPage>(input.address);
    const page: ContextPage = {
      address: input.address,
      type: input.type,
      summary: input.summary,
      fullContentRef: `sqlite://context-pages/${encodeURIComponent(input.address)}`,
      provenance: {
        sourceType: input.sourceType ?? "goal",
        sourceId: input.sourceId ?? input.goalId,
        createdBy: input.createdBy,
        capturedAt: existing?.createdAt ?? timestamp,
        derivation: existing ? [existing.contentHash] : [],
      },
      confidence: input.confidence ?? 1,
      importance: input.importance ?? 0.7,
      privacyClassification: input.privacyClassification ?? "internal",
      accessPolicy: {
        allowedGoalIds: [input.goalId],
        allowedAgentIds: input.allowedAgentIds ?? [],
        requiredCapabilities: ["memory.read"],
        providerUse: input.providerUse ?? "local_only",
      },
      relationships: [],
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
      lastAccessedAt: existing?.lastAccessedAt ?? null,
      contentHash: `sha256:${sha256(input.content)}`,
      version: (existing?.version ?? 0) + 1,
    };
    this.store.putContextPage(page, input.content);
    this.journal.record(input.goalId, "context.allocated", {
      operation: existing ? "page_versioned" : "page_created",
      address: page.address,
      version: page.version,
      type: page.type,
      privacyClassification: page.privacyClassification,
    });
    return page;
  }

  allocate(
    agentId: string,
    page: ContextPage,
    loaded = false,
  ): ContextAllocation {
    const allocationTimestamp = now();
    this.store.allocateContext(
      agentId,
      page.address,
      loaded,
      allocationTimestamp,
    );
    const allocations = this.store.listContextAllocations(agentId);
    const pages = allocations
      .map(({ address }) => this.store.getContextPage<ContextPage>(address))
      .filter((candidate): candidate is ContextPage => candidate !== undefined);
    const result: ContextAllocation = {
      pageReferences: pages.map((candidate) => ({
        address: candidate.address,
        summary: candidate.summary,
        version: candidate.version,
        contentHash: candidate.contentHash,
      })),
      maxPages: 16,
      maxTokens: 16_000,
      allocatedAt: allocations[0]?.allocatedAt ?? allocationTimestamp,
    };
    const agent = this.store.getAgent<
      Record<string, unknown> & {
        id: string;
        parentGoalId: string;
        assignedTaskId: string;
        state: string;
        parentAgentId?: string | null;
        createdAt: string;
        updatedAt: string;
      }
    >(agentId);
    this.journal.record(agent.parentGoalId, "context.allocated", {
      agentId,
      address: page.address,
      loaded,
    });
    return result;
  }

  allocationFor(agentId: string): ContextAllocation {
    const allocations = this.store.listContextAllocations(agentId);
    const pages = allocations
      .map(({ address }) => this.store.getContextPage<ContextPage>(address))
      .filter((candidate): candidate is ContextPage => candidate !== undefined);
    return {
      pageReferences: pages.map((page) => ({
        address: page.address,
        summary: page.summary,
        version: page.version,
        contentHash: page.contentHash,
      })),
      maxPages: 16,
      maxTokens: 16_000,
      allocatedAt: allocations[0]?.allocatedAt ?? now(),
    };
  }

  getView(address: string): ContextPageView {
    const page = this.store.getContextPage<ContextPage>(address);
    if (!page) notFound("Context page", address);
    const content = this.store.getContextContent(address);
    if (content === undefined) notFound("Context content", address);
    return {
      page,
      content: {
        address: page.address,
        version: page.version,
        contentHash: page.contentHash,
        contentType: "text/plain",
        encoding: "utf8",
        content,
      },
    };
  }

  list(
    filters: {
      type?: string;
      privacyClassification?: string;
      query?: string;
      limit?: number;
    } = {},
  ): ContextPage[] {
    return this.store.listContextPages<ContextPage>(filters);
  }

  resolve(request: MemoryResolveRequest): MemoryResolution {
    const agent = this.store.getAgent<AgentProcess>(request.agentId);
    if (agent.parentGoalId !== request.goalId) {
      throw new KernelError(
        "POLICY_DENIED",
        "Agent does not belong to the requested goal",
        403,
      );
    }
    this.capabilities.assertGranted(request.agentId, "memory.read", {
      goalId: request.goalId,
      taskId: agent.assignedTaskId,
    });

    const requestedAddress = request.address ?? null;
    const semanticQuery = request.semanticQuery ?? null;
    let candidates: ContextPage[];
    let reason: ContextPageFault["reason"];
    if (requestedAddress) {
      const page = this.store.getContextPage<ContextPage>(requestedAddress);
      if (!page) {
        reason = "address_missing";
        candidates = [];
      } else {
        const allocation = this.store.getContextAllocation(
          request.agentId,
          requestedAddress,
        );
        reason = allocation?.loaded ? "stale_version" : "content_not_loaded";
        candidates = [page];
      }
    } else {
      reason = "semantic_query";
      candidates = [];
      let offset = 0;
      while (true) {
        const page = this.store.listContextPages<ContextPage>({
          ...(semanticQuery === null ? {} : { query: semanticQuery }),
          limit: 500,
          offset,
        });
        candidates.push(...page);
        if (page.length < 500) break;
        offset += page.length;
      }
    }

    if (request.filters?.types)
      candidates = candidates.filter((page) =>
        request.filters?.types?.includes(page.type),
      );
    if (request.filters?.privacyClassifications) {
      candidates = candidates.filter((page) =>
        request.filters?.privacyClassifications?.includes(
          page.privacyClassification,
        ),
      );
    }
    if (request.filters?.minimumConfidence !== undefined) {
      candidates = candidates.filter(
        (page) => page.confidence >= (request.filters?.minimumConfidence ?? 0),
      );
    }
    if (request.filters?.metadata !== undefined) {
      candidates = candidates.filter((page) =>
        matchesStructuredFilter(page, request.filters?.metadata),
      );
    }
    const faultTimestamp = now();
    const faultId = id("fault");
    this.journal.record(
      request.goalId,
      "context.page_faulted",
      {
        faultId,
        agentId: request.agentId,
        requestedAddress,
        semanticQuery,
        reason,
      },
      {
        actor: { type: "agent", id: request.agentId },
        agentId: request.agentId,
      },
    );

    const allowedPages: ContextPage[] = [];
    const pageViews: ContextPageView[] = [];
    const accessRecords: ContextAccessRecord[] = [];
    for (const page of candidates) {
      if (allowedPages.length >= request.limit) break;
      const allowedGoal = page.accessPolicy.allowedGoalIds.includes(
        request.goalId,
      );
      const allowedAgent =
        page.accessPolicy.allowedAgentIds.length === 0 ||
        page.accessPolicy.allowedAgentIds.includes(request.agentId);
      const hasRequiredCapabilities =
        page.accessPolicy.requiredCapabilities.every((capabilityId) => {
          try {
            this.capabilities.assertGranted(request.agentId, capabilityId, {
              goalId: request.goalId,
              taskId: agent.assignedTaskId,
            });
            return true;
          } catch {
            return false;
          }
        });
      const allocations = this.store.listContextAllocations(request.agentId);
      const alreadyLoaded = allocations.some(
        ({ address, loaded }) => address === page.address && loaded,
      );
      const loadedAllocations = allocations.filter(({ loaded }) => loaded);
      const loadedTokens = loadedAllocations.reduce((total, allocation) => {
        const content = this.store.getContextContent(allocation.address) ?? "";
        return total + Math.ceil(content.length / 4);
      }, 0);
      const candidateTokens = Math.ceil(
        (this.store.getContextContent(page.address) ?? "").length / 4,
      );
      const withinPageBudget =
        alreadyLoaded ||
        loadedAllocations.length < agent.contextAllocation.maxPages;
      const withinTokenBudget =
        alreadyLoaded ||
        loadedTokens + candidateTokens <= agent.contextAllocation.maxTokens;
      const policyDecision: ContextAccessRecord["policyDecision"] =
        allowedGoal &&
        allowedAgent &&
        hasRequiredCapabilities &&
        withinPageBudget &&
        withinTokenBudget
          ? "allowed"
          : "denied";
      const accessTimestamp = now();
      const record: ContextAccessRecord = {
        id: id("access"),
        goalId: request.goalId,
        agentId: request.agentId,
        address: page.address,
        version: page.version,
        purpose: request.purpose,
        policyDecision,
        accessedAt: accessTimestamp,
      };
      accessRecords.push(record);
      this.journal.record(
        request.goalId,
        policyDecision === "allowed" ? "context.read" : "context.access_denied",
        {
          accessId: record.id,
          agentId: request.agentId,
          address: page.address,
          version: page.version,
          purpose: request.purpose,
          policyDecision,
          policyChecks: {
            allowedGoal,
            allowedAgent,
            hasRequiredCapabilities,
            withinPageBudget,
            withinTokenBudget,
          },
        },
        {
          actor: { type: "agent", id: request.agentId },
          agentId: request.agentId,
        },
      );
      if (policyDecision !== "allowed") continue;
      const updatedPage: ContextPage = {
        ...page,
        lastAccessedAt: accessTimestamp,
        updatedAt: accessTimestamp,
      };
      const content = this.store.getContextContent(page.address) ?? "";
      this.store.putContextPage(updatedPage, content);
      this.store.markContextLoaded(
        request.agentId,
        page.address,
        accessTimestamp,
      );
      allowedPages.push(updatedPage);
      pageViews.push({
        page: updatedPage,
        content: {
          address: updatedPage.address,
          version: updatedPage.version,
          contentHash: updatedPage.contentHash,
          contentType: "text/plain",
          encoding: "utf8",
          content,
        },
      });
    }

    const resolvedAt = now();
    const fault: ContextPageFault = {
      id: faultId,
      goalId: request.goalId,
      agentId: request.agentId,
      requestedAddress,
      semanticQuery,
      reason,
      requestedAt: faultTimestamp,
      resolvedAt,
      resolvedAddresses: allowedPages.map(({ address }) => address),
      deniedReason:
        candidates.length > 0 && allowedPages.length === 0
          ? "Context access policy denied every candidate"
          : null,
    };
    this.journal.record(request.goalId, "context.page_fault_resolved", {
      faultId,
      agentId: request.agentId,
      resolvedAddresses: fault.resolvedAddresses,
      deniedReason: fault.deniedReason,
    });
    return { fault, pages: pageViews, accessRecords };
  }
}
