export class ApiError extends Error {
  status: number;
  code?: string;
  extra?: Record<string, unknown>;

  constructor(
    status: number,
    message: string,
    code?: string,
    extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function errorResponseBody(error: unknown): {
  status: number;
  body: Record<string, unknown>;
} {
  if (error instanceof ApiError) {
    return {
      status: error.status,
      body: { error: error.message, code: error.code, ...error.extra },
    };
  }

  console.error(error);
  return {
    status: 500,
    body: { error: "Something went wrong on the desk. Try again.", code: "server_error" },
  };
}
