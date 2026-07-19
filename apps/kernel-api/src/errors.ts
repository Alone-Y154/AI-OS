export type ErrorCode =
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "INVALID_STATE_TRANSITION"
  | "CONFLICT"
  | "POLICY_DENIED"
  | "APPROVAL_REQUIRED"
  | "BUDGET_EXCEEDED"
  | "MODEL_PROVIDER_ERROR"
  | "INTERNAL_ERROR";

export class KernelError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode;
  readonly details?: unknown;

  constructor(
    code: ErrorCode,
    message: string,
    statusCode = 400,
    details?: unknown,
  ) {
    super(message);
    this.name = "KernelError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function notFound(entity: string, id: string): never {
  throw new KernelError("NOT_FOUND", `${entity} '${id}' was not found`, 404);
}

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details?: unknown;
  };
}

export function toApiError(error: unknown): {
  statusCode: number;
  body: ApiErrorBody;
} {
  if (error instanceof KernelError) {
    const details = error.details;
    return {
      statusCode: error.statusCode,
      body: {
        error: {
          code: error.code,
          message: error.message,
          ...(details === undefined ? {} : { details }),
        },
      },
    };
  }

  return {
    statusCode: 500,
    body: {
      error: {
        code: "INTERNAL_ERROR",
        message: "The kernel could not complete the request",
      },
    },
  };
}
