const plain = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Splits a sentence at every reference it names, so each can be shown as a link. Brackets around them are dropped. */
export function pieces(text: string, names: string[]): (string | { ref: string })[] {
  const said = text.replace(/\*\*/g, "");
  if (!names.length) return [said];
  const one = `(?:${[...names]
      .sort((a, b) => b.length - a.length)
      .map(plain)
      .join("|")})`,
    open = said.replace(
      new RegExp(String.raw`\s*[[(]((?:${one}(?:,? and |[,;] ?| )?)+)[\])]`, "g"),
      (_, inside: string) => ` ${inside.replace(/,? and |[,;] ?/g, " ").trim()}`,
    );
  return open
    .split(new RegExp(String.raw`(?<![\w·-])(${one})(?![\w·-])`))
    .map((part, i) => (i % 2 ? { ref: part } : part))
    .filter((part) => part !== "");
}
