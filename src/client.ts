import {
  VeriBulkApiError,
  VeriBulkAuthenticationError,
  VeriBulkConnectionError,
  VeriBulkInsufficientCreditsError,
  VeriBulkNotFoundError,
  VeriBulkNotReadyError,
  VeriBulkRateLimitError,
  VeriBulkTimeoutError,
  VeriBulkValidationError,
} from "./errors.js";
import type {
  AccountInfo,
  BulkJob,
  DownloadFilter,
  VeriBulkClientOptions,
  VerifyResult,
  WaitOptions,
} from "./types.js";

export const VERSION = "0.1.0";
export const DEFAULT_BASE_URL = "https://veribulk.com";

const ERRORS: Record<number, typeof VeriBulkApiError> = {
  400: VeriBulkValidationError,
  401: VeriBulkAuthenticationError,
  402: VeriBulkInsufficientCreditsError,
  404: VeriBulkNotFoundError,
  409: VeriBulkNotReadyError,
  429: VeriBulkRateLimitError,
};

interface RequestOptions {
  json?: unknown;
  form?: FormData;
  query?: Record<string, string>;
  expect?: "json" | "text";
}

class Resource {
  constructor(protected readonly client: VeriBulk) {}
}

export class Bulk extends Resource {
  /** Create a bulk job from a list of addresses. Duplicates are removed before credits are reserved. */
  async create(
    emails: string[],
    options: { name?: string } = {},
  ): Promise<BulkJob> {
    if (!Array.isArray(emails) || emails.length === 0) {
      throw new TypeError("emails must contain at least one address");
    }
    return this.client.request("POST", "/v1/bulk", {
      json: { emails, ...(options.name ? { name: options.name } : {}) },
    });
  }

  /** Create a bulk job from a CSV, TSV, TXT or XLSX file. The email column is detected automatically. */
  async upload(
    file: Blob | Uint8Array | string,
    options: { filename?: string; name?: string } = {},
  ): Promise<BulkJob> {
    let blob: Blob;
    let filename = options.filename;
    if (typeof file === "string") {
      const { readFile } = await import("node:fs/promises");
      const { basename } = await import("node:path");
      blob = new Blob([await readFile(file)]);
      filename ??= basename(file);
    } else if (file instanceof Blob) {
      blob = file;
    } else {
      blob = new Blob([new Uint8Array(file)]);
    }
    const form = new FormData();
    form.append("file", blob, filename ?? "emails.csv");
    if (options.name) form.append("name", options.name);
    return this.client.request("POST", "/v1/bulk", { form });
  }

  /** Get job status, progress and counts. */
  async get(jobId: string): Promise<BulkJob> {
    return this.client.request("GET", `/v1/bulk/${encodeURIComponent(jobId)}`);
  }

  /**
   * Download results as CSV text. Columns: email, status, reason, score, safe_to_send,
   * role, free, disposable, provider, mx. Use filter "partial" while a job is running.
   */
  async download(
    jobId: string,
    options: { filter?: DownloadFilter } = {},
  ): Promise<string> {
    return this.client.request(
      "GET",
      `/v1/bulk/${encodeURIComponent(jobId)}/download`,
      {
        query: { filter: options.filter ?? "all" },
        expect: "text",
      },
    );
  }

  /** Poll until the job is completed or failed. */
  async wait(jobId: string, options: WaitOptions = {}): Promise<BulkJob> {
    const interval = options.pollIntervalMs ?? 5000;
    const timeout = options.timeoutMs ?? 3_600_000;
    const started = Date.now();
    for (;;) {
      const job = await this.get(jobId);
      options.onProgress?.(job);
      if (job.status === "completed" || job.status === "failed") return job;
      if (Date.now() - started > timeout) {
        throw new VeriBulkTimeoutError(
          `Bulk job ${jobId} did not finish within ${timeout} ms`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, interval));
    }
  }
}

export class Account extends Resource {
  /** Email, credit balance, number of bulk jobs and webhook URL. */
  async get(): Promise<AccountInfo> {
    return this.client.request("GET", "/v1/account");
  }
}

export class VeriBulk {
  readonly baseUrl: string;
  readonly bulk: Bulk;
  readonly account: Account;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: VeriBulkClientOptions | string = {}) {
    const opts = typeof options === "string" ? { apiKey: options } : options;
    const apiKey = opts.apiKey ?? process.env.VERIBULK_API_KEY;
    if (!apiKey)
      throw new TypeError("apiKey is required (or set VERIBULK_API_KEY)");
    this.apiKey = apiKey;
    this.baseUrl = (opts.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.fetchImpl = opts.fetch ?? globalThis.fetch;
    this.bulk = new Bulk(this);
    this.account = new Account(this);
  }

  /** Verify one email address. Results with status "unknown" are not charged. */
  async verify(email: string): Promise<VerifyResult> {
    const value = String(email ?? "").trim();
    if (!value) throw new TypeError("email is required");
    return this.request("POST", "/v1/verify", { json: { email: value } });
  }

  /** @internal */
  async request<T>(
    method: string,
    path: string,
    options: RequestOptions = {},
  ): Promise<T> {
    let url = `${this.baseUrl}${path}`;
    if (options.query)
      url += `?${new URLSearchParams(options.query).toString()}`;
    const headers: Record<string, string> = {
      Accept:
        options.expect === "text"
          ? "text/csv, application/json"
          : "application/json",
      Authorization: `Bearer ${this.apiKey}`,
      "User-Agent": `veribulk-node/${VERSION} node/${process.versions.node}`,
    };
    let body: string | FormData | undefined;
    if (options.json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.json);
    } else if (options.form) {
      body = options.form;
    }

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers,
        body,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new VeriBulkConnectionError(
        `Could not connect to the VeriBulk API: ${(error as Error).message}`,
      );
    }

    const text = await response.text();
    if (response.ok) {
      if (options.expect === "text") return text as T;
      try {
        return (text ? JSON.parse(text) : {}) as T;
      } catch {
        throw new VeriBulkApiError(
          "The VeriBulk API returned an invalid JSON response.",
          response.status,
        );
      }
    }

    let payload: unknown;
    try {
      payload = text ? JSON.parse(text) : undefined;
    } catch {
      payload = undefined;
    }
    const err = (
      payload as { error?: { code?: string; message?: string } | string }
    )?.error;
    const code = typeof err === "object" ? err?.code : undefined;
    const message =
      (typeof err === "object" ? err?.message : err) ??
      code ??
      `VeriBulk API error (HTTP ${response.status})`;
    const ErrorClass = ERRORS[response.status] ?? VeriBulkApiError;
    throw new ErrorClass(message, response.status, code, payload);
  }
}
