import { KernelError } from "../errors.js";
import {
  DeterministicModelProvider,
  type ModelProvider,
  type ModelProviderMetadata,
} from "./model-provider.js";
import { OpenAIResponsesProvider } from "./openai-provider.js";

export class ModelFabric {
  private readonly providers = new Map<string, ModelProvider>();
  private readonly defaultProviderId: string;

  constructor(
    providers?: readonly ModelProvider[],
    defaultProviderId?: string,
  ) {
    const initialProviders = providers ?? [
      new DeterministicModelProvider(),
      new OpenAIResponsesProvider(),
    ];
    for (const provider of initialProviders)
      this.providers.set(provider.metadata.id, provider);
    this.defaultProviderId =
      defaultProviderId ??
      (process.env.AETHER_MODEL_PROVIDER === "openai"
        ? [...this.providers.keys()].find((key) => key.startsWith("openai."))
        : "deterministic.default") ??
      "deterministic.default";
  }

  get(providerId = this.defaultProviderId): ModelProvider {
    const provider = this.providers.get(providerId);
    if (!provider)
      throw new KernelError(
        "NOT_FOUND",
        `Model provider '${providerId}' is not registered`,
        404,
      );
    if (!provider.metadata.configured) {
      throw new KernelError(
        "MODEL_PROVIDER_ERROR",
        `Model provider '${providerId}' is not configured`,
        503,
      );
    }
    return provider;
  }

  defaultMetadata(): ModelProviderMetadata {
    return this.get().metadata;
  }

  list(): ModelProviderMetadata[] {
    return [...this.providers.values()].map(({ metadata }) => metadata);
  }

  async health(): Promise<
    Array<
      ModelProviderMetadata & {
        health: Awaited<ReturnType<ModelProvider["healthCheck"]>>;
      }
    >
  > {
    return Promise.all(
      [...this.providers.values()].map(async (provider) => ({
        ...provider.metadata,
        health: await provider.healthCheck(),
      })),
    );
  }
}
