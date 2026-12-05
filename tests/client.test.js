import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  VeriBulk,
  VeriBulkAuthenticationError,
  VeriBulkInsufficientCreditsError,
  VeriBulkNotFoundError,
  VeriBulkNotReadyError,
  VeriBulkSignatureError,
  VeriBulkTimeoutError,
  VeriBulkValidationError,
  computeSignature,
  constructEvent,
  verifySignature,
} from "../dist/index.js";
import { run } from "../dist/cli.js";

function fixture(...responses) {
  const calls = [];
  const queue = responses.length ? responses : [[200, { ok: true }]];
  const fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    const [status, payload] = queue.length > 1 ? queue.shift() : queue[0];
    const body =
      typeof payload === "string" ? payload : JSON.stringify(payload);
    return new Response(body, { status });
  };
  return { client: new VeriBulk({ apiKey: "vb_test", fetch }), calls };
}

const VERIFY_OK = {
  email: "jane@acme.com",
  status: "valid",
  reason: "mailbox_accepts_mail",
  score: 97,
  safe_to_send: true,
};

test("verify posts JSON with bearer key", async () => {
  const { client, calls } = fixture([200, VERIFY_OK]);
  const result = await client.verify(" jane@acme.com ");
  assert.equal(result.status, "valid");
  assert.equal(calls[0].url, "https://veribulk.com/v1/verify");
  assert.equal(calls[0].options.method, "POST");
  assert.equal(calls[0].options.headers.Authorization, "Bearer vb_test");
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    email: "jane@acme.com",
  });
});

test("api key from string and environment", () => {
  assert.ok(new VeriBulk("vb_x"));
  process.env.VERIBULK_API_KEY = "vb_env";
  assert.ok(new VeriBulk());
  delete process.env.VERIBULK_API_KEY;
  assert.throws(() => new VeriBulk(), TypeError);
});

test("bulk create, get, download", async () => {
  const { client, calls } = fixture(
    [201, { id: "j1", status: "queued" }],
    [200, { id: "j1", status: "running" }],
    [200, "email,status\njane@acme.com,valid\n"],
  );
  await client.bulk.create(["a@x.com", "b@y.org"], { name: "Signups" });
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    emails: ["a@x.com", "b@y.org"],
    name: "Signups",
  });
  assert.equal((await client.bulk.get("j1")).status, "running");
  const csv = await client.bulk.download("j1", { filter: "safe" });
  assert.match(csv, /jane@acme.com,valid/);
  assert.equal(
    calls[2].url,
    "https://veribulk.com/v1/bulk/j1/download?filter=safe",
  );
  await assert.rejects(client.bulk.create([]), TypeError);
});

test("bulk upload sends multipart form", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vb-"));
  const path = join(dir, "list.csv");
  await writeFile(path, "email\njane@acme.com\n");
  const { client, calls } = fixture([201, { id: "j2", status: "queued" }]);
  await client.bulk.upload(path, { name: "List" });
  const form = calls[0].options.body;
  assert.ok(form instanceof FormData);
  assert.equal(form.get("name"), "List");
  assert.equal(form.get("file").name, "list.csv");
});

test("bulk wait polls to completion and times out", async () => {
  const { client } = fixture(
    [200, { id: "j", status: "queued" }],
    [200, { id: "j", status: "completed" }],
  );
  const seen = [];
  const job = await client.bulk.wait("j", {
    pollIntervalMs: 1,
    onProgress: (j) => seen.push(j),
  });
  assert.equal(job.status, "completed");
  assert.equal(seen.length, 2);
  const slow = fixture([200, { id: "j", status: "running" }]);
  await assert.rejects(
    slow.client.bulk.wait("j", { pollIntervalMs: 1, timeoutMs: -1 }),
    VeriBulkTimeoutError,
  );
});

test("maps API errors to typed exceptions", async () => {
  const cases = [
    [400, "missing_email", VeriBulkValidationError],
    [401, "invalid_api_key", VeriBulkAuthenticationError],
    [402, "insufficient_credits", VeriBulkInsufficientCreditsError],
    [404, "not_found", VeriBulkNotFoundError],
    [409, "not_ready", VeriBulkNotReadyError],
  ];
  for (const [status, code, ErrorClass] of cases) {
    const { client } = fixture([status, { error: { code, message: "m" } }]);
    await assert.rejects(client.account.get(), (error) => {
      assert.ok(error instanceof ErrorClass);
      assert.equal(error.statusCode, status);
      assert.equal(error.code, code);
      return true;
    });
  }
});

test("connection failures become VeriBulkConnectionError", async () => {
  const client = new VeriBulk({
    apiKey: "k",
    fetch: async () => {
      throw new Error("ECONNREFUSED");
    },
  });
  await assert.rejects(client.account.get(), {
    name: "VeriBulkConnectionError",
  });
});

test("webhook signatures", () => {
  const body = '{"event":"bulk.completed","data":{"id":"j"}}';
  const sig = computeSignature(body, "whsec");
  assert.match(sig, /^sha256=[0-9a-f]{64}$/);
  assert.ok(verifySignature(body, sig, "whsec"));
  assert.ok(verifySignature(Buffer.from(body), sig.slice(7), "whsec"));
  assert.ok(!verifySignature(body + " ", sig, "whsec"));
  assert.ok(!verifySignature(body, undefined, "whsec"));
  assert.equal(constructEvent(body, sig, "whsec").event, "bulk.completed");
  assert.throws(
    () => constructEvent(body, "sha256=00", "whsec"),
    VeriBulkSignatureError,
  );
});

test("cli verify and auth error exit codes", async () => {
  const log = console.log;
  const err = console.error;
  const out = [];
  console.log = (line) => out.push(line);
  console.error = (line) => out.push(line);
  try {
    const ok = fixture([200, VERIFY_OK]);
    assert.equal(await run(["verify", "jane@acme.com"], ok.client), 0);
    assert.match(out.join("\n"), /jane@acme.com\tvalid\tmailbox_accepts_mail/);
    const bad = fixture([
      401,
      { error: { code: "invalid_api_key", message: "Bad key" } },
    ]);
    assert.equal(await run(["account"], bad.client), 1);
    assert.match(out.join("\n"), /invalid_api_key/);
    const dir = await mkdtemp(join(tmpdir(), "vb-"));
    const target = join(dir, "out.csv");
    const dl = fixture([200, "email,status\n"]);
    assert.equal(
      await run(
        ["download", "j", "--filter", "valid", "-o", target],
        dl.client,
      ),
      0,
    );
    assert.equal(await readFile(target, "utf8"), "email,status\n");
  } finally {
    console.log = log;
    console.error = err;
  }
});
