# VeriBulk Node.js SDK

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Official, dependency-free Node.js and TypeScript client and CLI for the
[VeriBulk](https://veribulk.com/?utm_source=github&utm_medium=sdk&utm_campaign=veribulk_node) email verification API. Verify addresses in real time,
clean lists with bulk jobs, detect [catch-all domains](https://veribulk.com/catch-all-email-verification-api/?utm_source=github&utm_medium=sdk&utm_campaign=veribulk_node)
and verify signed webhooks.

- Single checks: syntax, DNS, MX, disposable, role, free provider and mailbox (SMTP) checks
- Bulk jobs from an array or a CSV, TSV, TXT or XLSX file, with filtered CSV downloads
- HMAC SHA-256 webhook signature helpers
- Full TypeScript types, ESM, Node.js 20+, zero runtime dependencies

## Install

```bash
npm install https://github.com/blureshot/veribulk-node/releases/download/v0.1.0/veribulk-0.1.0.tgz
```

The package is prepared for the npm registry as `veribulk`; once published, `npm install veribulk` will work.

Create an API key in the VeriBulk dashboard under **API Keys and Webhooks**. New accounts start with
200 free credits. See [pricing](https://veribulk.com/pricing/?utm_source=github&utm_medium=sdk&utm_campaign=veribulk_node).

## Verify one address

```ts
import { VeriBulk } from "veribulk";

const client = new VeriBulk({ apiKey: process.env.VERIBULK_API_KEY });

const result = await client.verify("jane@acme.com");
console.log(result.status, result.reason, result.score, result.safe_to_send);
// e.g. valid mailbox_accepts_mail 97 true

if (result.status === "catch_all") console.log("Domain accepts any address");
if (result.suggestion) console.log("Did you mean", result.suggestion);
```

`status` is one of `valid`, `invalid`, `catch_all`, `disposable`, `unknown`. `unknown` results are not charged.

## Bulk verification

```ts
// From an array
let job = await client.bulk.create(["jane@acme.com", "sam@example.org"], {
  name: "Webinar signups",
});

// Or from a file path, Blob or Uint8Array (CSV, TSV, TXT or XLSX)
job = await client.bulk.upload("contacts.csv", { name: "CRM export" });

job = await client.bulk.wait(job.id, {
  onProgress: (j) => console.log(`${j.percent}%`),
});
console.log(job.counts);

const csv = await client.bulk.download(job.id, { filter: "safe" });
```

Filters: `all` (default), `valid`, `safe` (valid, not role, not disposable), `catch_all`,
`invalid` (invalid and disposable), `unknown`, `partial` (rows processed so far while the job runs).
Duplicates are removed before credits are reserved; `unknown` results are refunded when the job completes.

## Account

```ts
const account = await client.account.get();
console.log(account.credits);
```

## Webhooks

When a bulk job finishes VeriBulk sends `POST` with event `bulk.completed` and header
`X-VeriBulk-Signature: sha256=<HMAC SHA-256 of the raw body>`.

```ts
import express from "express";
import { constructEvent, VeriBulkSignatureError } from "veribulk";

const app = express();

app.post(
  "/veribulk/webhook",
  express.raw({ type: "application/json" }),
  (req, res) => {
    try {
      const event = constructEvent(
        req.body,
        req.get("X-VeriBulk-Signature"),
        process.env.VERIBULK_WEBHOOK_SECRET!,
      );
      if (event.event === "bulk.completed")
        console.log("Job finished", event.data.id, event.data.counts);
      res.sendStatus(204);
    } catch (error) {
      if (error instanceof VeriBulkSignatureError) return res.sendStatus(400);
      throw error;
    }
  },
);
```

## CLI

```bash
export VERIBULK_API_KEY=YOUR_API_KEY

npx veribulk verify jane@acme.com sam@example.org
npx veribulk verify jane@acme.com --json
npx veribulk account
npx veribulk bulk --file contacts.csv --name "CRM export" --wait --filter safe -o safe.csv
npx veribulk status <job-id>
npx veribulk download <job-id> --filter catch_all -o catch_all.csv
```

## Errors

All errors extend `VeriBulkError`. API errors (`VeriBulkApiError`) expose `statusCode`, `code` and `response`.

| HTTP | Class                              | Codes                                                                               |
| ---- | ---------------------------------- | ----------------------------------------------------------------------------------- |
| 400  | `VeriBulkValidationError`          | `missing_email`, `invalid_json`, `missing_emails`, `invalid_file`, `invalid_filter` |
| 401  | `VeriBulkAuthenticationError`      | `missing_api_key`, `invalid_api_key`                                                |
| 402  | `VeriBulkInsufficientCreditsError` | `insufficient_credits`                                                              |
| 404  | `VeriBulkNotFoundError`            | `not_found`                                                                         |
| 409  | `VeriBulkNotReadyError`            | `not_ready`                                                                         |
| 429  | `VeriBulkRateLimitError`           |                                                                                     |

Network failures throw `VeriBulkConnectionError`; `bulk.wait()` throws `VeriBulkTimeoutError`.

## Links

- [VeriBulk](https://veribulk.com/?utm_source=github&utm_medium=sdk&utm_campaign=veribulk_node): bulk email verification with one-time credit packs, no subscription
- [API documentation](https://veribulk.com/api-docs/?utm_source=github&utm_medium=sdk&utm_campaign=veribulk_node) and [OpenAPI 3.1 spec](https://veribulk.com/openapi.yaml)
- [Pricing](https://veribulk.com/pricing/?utm_source=github&utm_medium=sdk&utm_campaign=veribulk_node): from $5 for 20,000 credits, credits never expire
- Python SDK: [veribulk-python](https://github.com/blureshot/veribulk-python) (`pip install veribulk`)
- n8n node: [n8n-nodes-veribulk](https://github.com/blureshot/n8n-nodes-veribulk)
- Postman collection and examples: [veribulk-api](https://github.com/blureshot/veribulk-api)

## Development

```bash
npm ci
npm run check
npm test
npm pack --dry-run
```

## License

MIT, see [LICENSE](LICENSE). Support: support@veribulk.com
