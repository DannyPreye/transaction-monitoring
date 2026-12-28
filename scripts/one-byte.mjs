// Halves the room that the program itself takes in memory on Cloudflare, where a Worker has 128 MB for everything.
// wrangler runs this before it puts the program together: see "build" in wrangler.jsonc.
//
// The engine keeps the text of a program in memory. That takes one byte for each letter, or two for each as soon as a
// single one is outside Latin-1. The bundler writes such letters as codes, except in patterns, and the patterns that
// read bank emails look for "₦" and "–". Those few letters cost 12 MB. Here they become codes too, which mean the same.
import { readFileSync, writeFileSync } from "node:fs";

const file = ".open-next/server-functions/default/handler.mjs",
  text = readFileSync(file, "utf8"),
  // Right after a backslash a code would mean something else.
  odd = /(?<!\\)(?:\\\\)*\\[\u0100-\uffff]/.exec(text);
if (odd) throw new Error(`Leave out the backslash before the last letter of ${odd[0]} in the source. It needs none.`);
let changed = 0;
const plain = text.replace(/[\u0100-\uffff]/g, (letter) => {
  changed++;
  return `\\u${letter.charCodeAt(0).toString(16).padStart(4, "0")}`;
});
if (changed) writeFileSync(file, plain);
console.log(`${changed} letters written as codes, so that the program takes one byte per letter in memory.`);
