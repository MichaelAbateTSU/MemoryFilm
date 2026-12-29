/** A failure from an outside service. Codes are safe to store and log; provider messages are not kept. */
export class ProviderError extends Error {
  constructor(readonly code: string, readonly retryable: boolean) {
    super(code);
    this.name = 'ProviderError';
  }
}

/** A failure the caller can explain to the customer. */
export class AppError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: unknown) {
    super(message);
    this.name = 'AppError';
  }
}
