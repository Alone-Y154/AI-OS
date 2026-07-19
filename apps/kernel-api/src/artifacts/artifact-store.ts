import type { Artifact, ArtifactKind, JsonObject } from "@aether-os/contracts";
import { EventJournal } from "../events/journal.js";
import { KernelError } from "../errors.js";
import { KernelStore } from "../persistence/store.js";
import { id, now, sha256 } from "../util.js";

export interface StoredArtifact extends Artifact {
  content: string;
}

export interface ArtifactView {
  artifact: Artifact;
  content: {
    artifactId: string;
    contentType: string;
    encoding: "utf8";
    content: string;
    truncated: boolean;
  };
}

export interface CreateArtifactInput {
  goalId: string;
  producingAgentId?: string | null;
  sourceTaskId?: string | null;
  kind: ArtifactKind;
  name: string;
  description: string;
  contentType: string;
  content: string;
  metadata?: JsonObject;
  sourceType?: Artifact["provenance"]["sourceType"];
  modelProviderId?: string | null;
  modelId?: string | null;
  capabilityInvocationIds?: string[];
  contextAddresses?: string[];
}

function stripContent(stored: StoredArtifact): Artifact {
  const { content: _content, ...artifact } = stored;
  return artifact;
}

export class ArtifactStore {
  constructor(
    private readonly store: KernelStore,
    private readonly journal: EventJournal,
  ) {}

  create(input: CreateArtifactInput): Artifact {
    const artifactId = id("artifact");
    const contentBytes = Buffer.byteLength(input.content, "utf8");
    const artifact: StoredArtifact = {
      id: artifactId,
      parentGoalId: input.goalId,
      producingAgentId: input.producingAgentId ?? null,
      sourceTaskId: input.sourceTaskId ?? null,
      kind: input.kind,
      name: input.name,
      description: input.description,
      version: 1,
      contentType: input.contentType,
      storageRef: `sqlite://artifacts/${artifactId}`,
      contentHash: `sha256:${sha256(input.content)}`,
      sizeBytes: contentBytes,
      metadata: input.metadata ?? {},
      provenance: {
        sourceType:
          input.sourceType ?? (input.producingAgentId ? "agent" : "system"),
        sourceIds: [
          input.sourceTaskId ?? input.producingAgentId ?? input.goalId,
        ],
        modelProviderId: input.modelProviderId ?? null,
        modelId: input.modelId ?? null,
        capabilityInvocationIds: input.capabilityInvocationIds ?? [],
        contextAddresses: input.contextAddresses ?? [],
      },
      verificationStatus: "unverified",
      createdAt: now(),
      content: input.content,
    };
    this.store.putArtifact(artifact);
    this.journal.record(
      input.goalId,
      "artifact.created",
      {
        artifactId,
        kind: artifact.kind,
        name: artifact.name,
        producingAgentId: artifact.producingAgentId,
        sourceTaskId: artifact.sourceTaskId,
        contentHash: artifact.contentHash,
      },
      input.producingAgentId
        ? {
            actor: { type: "agent", id: input.producingAgentId },
            agentId: input.producingAgentId,
            ...(input.sourceTaskId === undefined
              ? {}
              : { taskId: input.sourceTaskId }),
          }
        : undefined,
    );
    return stripContent(artifact);
  }

  list(goalId: string): Artifact[] {
    return this.store.listArtifacts<StoredArtifact>(goalId).map(stripContent);
  }

  listViews(goalId: string): ArtifactView[] {
    return this.store
      .listArtifacts<StoredArtifact>(goalId)
      .map((stored) => this.toView(stored));
  }

  getView(artifactId: string): ArtifactView {
    return this.toView(this.store.getArtifact<StoredArtifact>(artifactId));
  }

  markVerification(
    goalId: string,
    artifactId: string,
    status: Artifact["verificationStatus"],
  ): Artifact {
    const stored = this.store.getArtifact<StoredArtifact>(artifactId);
    if (stored.parentGoalId !== goalId) {
      throw new KernelError(
        "POLICY_DENIED",
        `Artifact '${artifactId}' does not belong to goal '${goalId}'`,
        403,
      );
    }
    const updated: StoredArtifact = { ...stored, verificationStatus: status };
    this.store.putArtifact(updated);
    this.journal.record(goalId, "verification.check_completed", {
      artifactId,
      artifactVerificationStatus: status,
    });
    return stripContent(updated);
  }

  private toView(stored: StoredArtifact): ArtifactView {
    return {
      artifact: stripContent(stored),
      content: {
        artifactId: stored.id,
        contentType: stored.contentType,
        encoding: "utf8",
        content: stored.content,
        truncated: false,
      },
    };
  }
}
