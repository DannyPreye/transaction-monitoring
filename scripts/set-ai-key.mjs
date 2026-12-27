// Asks for the OpenRouter key once, checks that it works, then saves it for this computer and for the live app.
//
//   node scripts/set-ai-key.mjs
//
// The key is not shown while it is typed or pasted, and is never printed. It goes into .env.local, which git ignores,
// and to Cloudflare as a secret of the Worker.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { aiReady } from "./ai-ready.mjs";

const FILE = ".env.local",
  NAME = "OPENROUTER_API_KEY";

function hidden(question) {
  return new Promise((done, fail) => {
    const { stdin, stdout } = process;
    if (!stdin.isTTY) return fail(new Error("Run this in a terminal window, so it can ask for the key."));
    stdout.write(question);
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    let typed = "";
    const read = (text) => {
      for (const c of text) {
        if (c === "\r" || c === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", read);
          stdout.write("\n");
          return done(typed.trim());
        }
        if (c === "\u0003") process.exit(1);
        if (c === "\u007f" || c === "\b") typed = typed.slice(0, -1);
        else if (c >= " ") {
          typed += c;
          stdout.write("•");
        }
      }
    };
    stdin.on("data", read);
  });
}

process.on("uncaughtException", (e) => {
  console.error(e.message);
  process.exit(1);
});
const key = await hidden("Paste the OpenRouter key, then press Enter: ");
if (!key.startsWith("sk-or-"))
  throw new Error("That is not an OpenRouter key. They start with sk-or-. Nothing was saved.");

const res = await fetch("https://openrouter.ai/api/v1/key", { headers: { authorization: `Bearer ${key}` } });
if (!res.ok) throw new Error(`OpenRouter did not accept it (${res.status}). Nothing was saved.`);
const { data } = await res.json(),
  dollars = (n) => `$${Number(n ?? 0).toFixed(2)}`;
console.log(`The key works. Used so far: ${dollars(data?.usage)}.`);
console.log(
  data?.limit == null
    ? "It has NO spending limit. Set one at openrouter.ai, under Keys, to be safe."
    : `Its limit is ${dollars(data.limit)}.`,
);

const old = existsSync(FILE) ? readFileSync(FILE, "utf8") : "",
  rest = old.split(/\r?\n/).filter((l) => l && !l.startsWith(`${NAME}=`));
writeFileSync(FILE, [...rest, `${NAME}=${key}`, ""].join("\n"));
console.log("Saved for this computer.");

console.log("Trying both AI models…");
const ready = await aiReady(key);

console.log("Saving it for the live app…");
const put = spawnSync("pnpm", ["exec", "wrangler", "secret", "put", NAME], {
  input: `${key}\n`,
  shell: process.platform === "win32",
  stdio: ["pipe", "ignore", "inherit"],
});
if (put.status !== 0) {
  console.error("Cloudflare did not take it. The key is saved on this computer only.");
  process.exit(1);
}
console.log(
  ready
    ? "Done. The live app can use AI now."
    : "The key is saved, but a model did not answer. The line with ✗ above says why.",
);
