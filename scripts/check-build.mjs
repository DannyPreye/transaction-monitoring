// Stops a release that has a private value or the test database in it. Prints names and counts, never values.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const [dir, file] = process.argv.slice(2),
  secrets = readFileSync(file, "utf8")
    .split(/\r?\n/)
    .map((l) => /^([A-Z0-9_]+)=(.*)$/.exec(l))
    .filter(Boolean)
    .map(([, name, value]) => [name, value.trim().replace(/^(["'])(.*)\1$/, "$2")])
    .filter(([, value]) => value.length >= 8)
    // Part of an address is as bad as all of it.
    .flatMap(([name, value]) => {
      const password = /^postgres(?:ql)?:\/\/[^:]+:([^@]+)@/.exec(value)?.[1];
      return password
        ? [
            [name, value],
            [`${name} (password)`, password],
          ]
        : [[name, value]];
    }),
  found = [];
let files = 0;
const walk = (d) => {
  for (const name of readdirSync(d)) {
    const path = join(d, name);
    if (statSync(path).isDirectory()) walk(path);
    else {
      files++;
      if (/^\.env/.test(name)) found.push(`${path} is an .env file`);
      const text = readFileSync(path);
      for (const [secret, value] of secrets) if (text.includes(value)) found.push(`${secret} is in ${path}`);
      if (/\.wasm$|\.data$/.test(name) && /pglite|postgres/i.test(name))
        found.push(`${path} belongs to the test database`);
    }
  }
};
walk(dir);
if (!secrets.length) found.push(`${file} has no values to look for`);
if (found.length) {
  console.error(`Not safe to release:\n${found.join("\n")}`);
  process.exit(1);
}
console.log(`Checked ${files} files for ${secrets.length} private values. None found.`);
