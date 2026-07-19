import { z } from "zod";

export const PRODUCT_ID = "aether-os" as const;
export const PRODUCT_NAME = "AetherOS" as const;
export const CONTRACT_VERSION = "1.0.0" as const;

export const IdSchema = z
  .string()
  .min(3)
  .max(128)
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._:-]*$/,
    "Must be a stable, URL-safe identifier",
  );
export type Id = z.infer<typeof IdSchema>;

export const IsoTimestampSchema = z.iso.datetime({ offset: true });
export type IsoTimestamp = z.infer<typeof IsoTimestampSchema>;

export const SemanticAddressSchema = z
  .string()
  .max(512)
  .regex(
    /^ctx:\/\/(identity|preferences|goals|projects|artifacts|skills|system|sessions)\/[A-Za-z0-9][A-Za-z0-9._~!$&'()*+,;=:@%/-]*$/,
    "Must be an address in a supported ctx:// family",
  );
export type SemanticAddress = z.infer<typeof SemanticAddressSchema>;

export const StorageReferenceSchema = z
  .string()
  .max(2048)
  .regex(
    /^[a-z][a-z0-9+.-]*:\/\/\S+$/i,
    "Must be an absolute storage reference",
  );
export type StorageReference = z.infer<typeof StorageReferenceSchema>;

export const ContentHashSchema = z
  .string()
  .regex(/^sha256:[a-f0-9]{64}$/, "Must be a lowercase SHA-256 content hash");
export type ContentHash = z.infer<typeof ContentHashSchema>;

export const JsonValueSchema = z.json();
export type JsonValue = z.infer<typeof JsonValueSchema>;

export const JsonObjectSchema = z.record(z.string(), JsonValueSchema);
export type JsonObject = z.infer<typeof JsonObjectSchema>;

export const JsonSchemaDocumentSchema = JsonObjectSchema;
export type JsonSchemaDocument = z.infer<typeof JsonSchemaDocumentSchema>;

export const ContractMetadataSchema = z.strictObject({
  contractVersion: z.literal(CONTRACT_VERSION),
  labels: z.record(z.string().max(64), z.string().max(256)).default({}),
});
export type ContractMetadata = z.infer<typeof ContractMetadataSchema>;

export const PageInfoSchema = z.strictObject({
  nextCursor: z.string().min(1).nullable(),
  total: z.number().int().nonnegative(),
});
export type PageInfo = z.infer<typeof PageInfoSchema>;

export const HealthStatusValues = ["healthy", "degraded", "unhealthy"] as const;
export const HealthStatusSchema = z.enum(HealthStatusValues);
export type HealthStatus = z.infer<typeof HealthStatusSchema>;
