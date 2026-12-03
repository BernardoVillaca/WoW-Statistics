// Runs every tests/*.test.ts with Node's test runner through tsx. Listing the files here keeps it
// working on Windows shells and on Node 20, which doesn't expand globs for --test.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";

const files = readdirSync("tests")
  .filter((name) => name.endsWith(".test.ts"))
  .map((name) => path.join("tests", name));
const result = spawnSync(process.execPath, ["--import", "tsx", "--test", ...files], { stdio: "inherit" });
process.exit(result.status ?? 1);
