import { writeFile } from "node:fs/promises";
import process from "node:process";
import { VERSION, VeriBulk } from "./client.js";
import { VeriBulkError } from "./errors.js";
import type { DownloadFilter } from "./types.js";

const FILTERS = [
  "all",
  "valid",
  "safe",
  "catch_all",
  "invalid",
  "unknown",
  "partial",
];

function option(args: string[], ...names: string[]): string | undefined {
  for (const name of names) {
    const index = args.indexOf(name);
    if (index >= 0) return args[index + 1];
  }
  return undefined;
}

function positional(args: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg.startsWith("-")) {
      if (!["--json", "--wait"].includes(arg)) i++;
      continue;
    }
    out.push(arg);
  }
  return out;
}

function filterOf(args: string[]): DownloadFilter {
  const value = option(args, "--filter") ?? "all";
  if (!FILTERS.includes(value))
    throw new TypeError(`--filter must be one of ${FILTERS.join(", ")}`);
  return value as DownloadFilter;
}

function help(): void {
  console.log(`VeriBulk email verification CLI ${VERSION}  (https://veribulk.com)

Usage:
  veribulk verify <email> [email...] [--json]
  veribulk account
  veribulk bulk --file contacts.csv [--name NAME] [--wait] [--filter safe] [-o out.csv]
  veribulk bulk <email> [email...] [--name NAME] [--wait]
  veribulk status <job-id>
  veribulk download <job-id> [--filter all|valid|safe|catch_all|invalid|unknown|partial] [-o out.csv]

Environment:
  VERIBULK_API_KEY   API key from the VeriBulk dashboard (or pass --api-key)`);
}

async function output(text: string, path: string | undefined): Promise<void> {
  if (path) {
    await writeFile(path, text, "utf8");
    console.error(`Saved ${path}`);
  } else {
    process.stdout.write(text);
  }
}

export async function run(argv: string[], client?: VeriBulk): Promise<number> {
  const [command, ...args] = argv;
  if (
    !command ||
    command === "help" ||
    command === "--help" ||
    command === "-h"
  ) {
    help();
    return 0;
  }
  if (command === "--version" || command === "-v") {
    console.log(VERSION);
    return 0;
  }
  try {
    const api =
      client ??
      new VeriBulk({
        apiKey: option(args, "--api-key") ?? process.env.VERIBULK_API_KEY,
        baseUrl: process.env.VERIBULK_BASE_URL,
      });
    const rest = positional(args);
    switch (command) {
      case "verify": {
        if (rest.length === 0)
          throw new TypeError("verify needs at least one email");
        const results = [];
        for (const email of rest) results.push(await api.verify(email));
        if (args.includes("--json")) {
          console.log(
            JSON.stringify(
              results.length === 1 ? results[0] : results,
              null,
              2,
            ),
          );
        } else {
          for (const r of results) {
            console.log(
              `${r.email}\t${r.status}\t${r.reason ?? ""}\tscore=${r.score ?? ""}\tsafe_to_send=${r.safe_to_send}`,
            );
          }
        }
        break;
      }
      case "account":
        console.log(JSON.stringify(await api.account.get(), null, 2));
        break;
      case "bulk": {
        const file = option(args, "--file");
        const name = option(args, "--name");
        let job = file
          ? await api.bulk.upload(file, { name })
          : await api.bulk.create(rest, { name });
        if (args.includes("--wait")) {
          job = await api.bulk.wait(job.id, {
            onProgress: (j) =>
              console.error(
                `${j.status}: ${j.processed ?? 0}/${j.total ?? 0} (${j.percent ?? 0}%)`,
              ),
          });
          console.log(JSON.stringify(job, null, 2));
          const out = option(args, "-o", "--output");
          if (job.status === "completed" && out) {
            await output(
              await api.bulk.download(job.id, { filter: filterOf(args) }),
              out,
            );
          }
        } else {
          console.log(JSON.stringify(job, null, 2));
        }
        break;
      }
      case "status":
        console.log(JSON.stringify(await api.bulk.get(rest[0] ?? ""), null, 2));
        break;
      case "download":
        await output(
          await api.bulk.download(rest[0] ?? "", { filter: filterOf(args) }),
          option(args, "-o", "--output"),
        );
        break;
      default:
        help();
        return 2;
    }
    return 0;
  } catch (error) {
    if (error instanceof VeriBulkError || error instanceof TypeError) {
      const code = (error as { code?: string }).code;
      console.error(`error: ${error.message}${code ? ` (${code})` : ""}`);
      return 1;
    }
    throw error;
  }
}
