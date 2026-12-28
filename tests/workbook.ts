import { strFromU8, unzipSync } from "fflate";

const plain = (s: string) =>
    s
      .replace(/_x005F_/g, "_")
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&quot;", '"')
      .replaceAll("&amp;", "&"),
  columnOf = (ref: string) => [...ref.replace(/\d/g, "")].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0);
export type Read = { value: string | number; formula?: string };
export type ReadSheet = {
  cell: (ref: string) => string | number | null;
  formula: (ref: string) => string | undefined;
  /** What is in each row, from column B on. */ rows: (string | number | null)[][];
  all: Read[];
  xml: string;
};

/** Reads a workbook the plain way, without the code that wrote it. */
export function readWorkbook(bytes: Uint8Array) {
  const parts = Object.fromEntries(Object.entries(unzipSync(bytes)).map(([n, b]) => [n, strFromU8(b)])),
    words = [...parts["xl/sharedStrings.xml"].matchAll(/<si><t[^>]*>([\s\S]*?)<\/t><\/si>/g)].map((m) => plain(m[1])),
    names = [...parts["xl/workbook.xml"].matchAll(/<sheet name="([^"]*)"/g)].map((m) => plain(m[1])),
    sheets = new Map<string, ReadSheet>();
  for (const [i, name] of names.entries()) {
    const xml = parts[`xl/worksheets/sheet${i + 1}.xml`],
      cells = new Map<string, Read>(),
      rows: ReadSheet["rows"] = [];
    for (const [, r, inside] of xml.matchAll(/<row r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
      const row: (string | number | null)[] = [];
      for (const [, ref, about, body] of inside.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const v = /<v>([\s\S]*?)<\/v>/.exec(body ?? "")?.[1],
          f = /<f>([\s\S]*?)<\/f>/.exec(body ?? "")?.[1],
          type = /t="(\w+)"/.exec(about)?.[1];
        if (v === undefined) continue;
        const value = type === "s" ? words[Number(v)] : type === "str" ? plain(v) : Number(v);
        cells.set(ref, { value, ...(f && { formula: plain(f) }) });
        row[columnOf(ref) - 2] = value;
      }
      rows[Number(r)] = Array.from(row, (x) => x ?? null);
    }
    sheets.set(name, {
      cell: (ref) => cells.get(ref)?.value ?? null,
      formula: (ref) => cells.get(ref)?.formula,
      rows,
      all: [...cells.values()],
      xml,
    });
  }
  return { names, sheets, words, parts };
}
