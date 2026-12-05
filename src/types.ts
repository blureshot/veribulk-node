export type VerifyStatus =
  "valid" | "invalid" | "catch_all" | "disposable" | "unknown";
export type JobStatus = "queued" | "running" | "completed" | "failed";
export type DownloadFilter =
  "all" | "valid" | "safe" | "catch_all" | "invalid" | "unknown" | "partial";

export interface VeriBulkClientOptions {
  /** Defaults to process.env.VERIBULK_API_KEY */
  apiKey?: string;
  /** Defaults to https://veribulk.com */
  baseUrl?: string;
  /** Request timeout in milliseconds. Default 30000. */
  timeoutMs?: number;
  /** Custom fetch implementation (tests, proxies). */
  fetch?: typeof fetch;
}

export interface VerifyChecks {
  syntax?: boolean;
  domain?: boolean | null;
  mx?: boolean | null;
  disposable?: boolean;
  role?: boolean;
  free?: boolean;
  relay?: boolean;
  smtp?: "accepted" | "rejected" | "catch_all" | "unavailable" | "not_probed";
}

export interface VerifyResult {
  email: string;
  status: VerifyStatus;
  reason?: string;
  score?: number;
  safe_to_send?: boolean;
  checks?: VerifyChecks;
  provider?: { name?: string; key?: string };
  mx?: string[];
  suggestion?: string | null;
  engine?: "node" | "local";
  duration_ms?: number;
  credits_charged?: number;
  credits_remaining?: number;
}

export interface BulkCounts {
  valid?: number;
  invalid?: number;
  catch_all?: number;
  disposable?: number;
  unknown?: number;
  role?: number;
}

export interface BulkJob {
  id: string;
  name?: string;
  status: JobStatus;
  total?: number;
  processed?: number;
  percent?: number;
  counts?: BulkCounts;
  duplicates_removed?: number;
  credits_charged?: number;
  credits_refunded?: number;
  download_url?: string | null;
  created_at?: string;
  finished_at?: string | null;
}

export interface AccountInfo {
  email?: string;
  credits?: number;
  email_verified?: boolean;
  bulk_jobs?: number;
  webhook_url?: string | null;
}

export interface WaitOptions {
  /** Poll interval in milliseconds. Default 5000. */
  pollIntervalMs?: number;
  /** Give up after this many milliseconds. Default 3600000. */
  timeoutMs?: number;
  onProgress?: (job: BulkJob) => void;
}

export interface WebhookEvent<T = BulkJob> {
  event: "bulk.completed" | string;
  created_at?: string;
  data: T;
}
