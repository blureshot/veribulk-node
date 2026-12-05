export class VeriBulkError extends Error {
  override name = "VeriBulkError";
}

export class VeriBulkConnectionError extends VeriBulkError {
  override name = "VeriBulkConnectionError";
}

export class VeriBulkTimeoutError extends VeriBulkError {
  override name = "VeriBulkTimeoutError";
}

export class VeriBulkSignatureError extends VeriBulkError {
  override name = "VeriBulkSignatureError";
}

export class VeriBulkApiError extends VeriBulkError {
  override name = "VeriBulkApiError";

  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code?: string,
    public readonly response?: unknown,
  ) {
    super(message);
  }
}

/** HTTP 400: missing_email, invalid_json, missing_emails, invalid_file, invalid_filter */
export class VeriBulkValidationError extends VeriBulkApiError {
  override name = "VeriBulkValidationError";
}

/** HTTP 401: missing_api_key, invalid_api_key */
export class VeriBulkAuthenticationError extends VeriBulkApiError {
  override name = "VeriBulkAuthenticationError";
}

/** HTTP 402: insufficient_credits */
export class VeriBulkInsufficientCreditsError extends VeriBulkApiError {
  override name = "VeriBulkInsufficientCreditsError";
}

/** HTTP 404: not_found */
export class VeriBulkNotFoundError extends VeriBulkApiError {
  override name = "VeriBulkNotFoundError";
}

/** HTTP 409: not_ready */
export class VeriBulkNotReadyError extends VeriBulkApiError {
  override name = "VeriBulkNotReadyError";
}

/** HTTP 429 */
export class VeriBulkRateLimitError extends VeriBulkApiError {
  override name = "VeriBulkRateLimitError";
}
