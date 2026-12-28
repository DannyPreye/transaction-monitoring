import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PDFHexString, PDFName, PDFString, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { balanceDrawing, flowDrawing, type Drawing } from "../drawing";
import type { Claim } from "../insight";
import { count } from "../money";
import { pieces } from "../pieces";
import { period, WHEN, type Block, type Cell, type Item, type Report } from "../report";
import type { Severity } from "../rules";
import { moment } from "../time";
import { LEVEL } from "../words";

/*
 * Draws a finished report on A4 pages. Everything is placed by hand from the top left corner down, in points, because
 * the app runs where there is no browser that could print a page. It uses the colours and the letters of the app.
 */
const W = 595.28,
  H = 841.89,
  /** The room left at both sides. */ SIDE = 54,
  WIDE = W - 2 * SIDE,
  TOP = 60,
  BOTTOM = H - 66,
  /** The widest a line of text may run and still be easy to read. */ TEXT_WIDE = 452;

const sum = (list: number[]) => list.reduce((a, n) => a + n, 0);
const hex = (v: string): RGB => {
    const [r, g, b] = v.match(/../g)!.map((x) => parseInt(x, 16) / 255);
    return rgb(r, g, b);
  },
  INKS = {
    text: hex("0b2632"),
    quiet: hex("435d6a"),
    line: hex("d2dfe5"),
    axis: hex("8ba1ad"),
    water: hex("1b7aa6"),
    link: hex("115a7e"),
    buoy: hex("c9741a"),
    risk: hex("b52e17"),
    riskWash: hex("fcebe6"),
    amber: hex("7d5200"),
    amberWash: hex("fbf0cf"),
    paper: hex("ffffff"),
    wash: hex("eff5f7"),
    track: hex("e3ecf0"),
    deep: hex("0a2836"),
    deep2: hex("16465a"),
    deepText: hex("bdd4de"),
    foam: hex("8fd3ee"),
  };
type Ink = keyof typeof INKS;
type Face = "text" | "strong" | "narrow";
type Run = { t: string; f: Face; size: number; ink: Ink; to?: string };
type Placed = Run & { x: number; w: number };
type Line = { runs: Placed[]; w: number };
type Table = Extract<Block, { is: "table" }>;

/** Letters the font does not have, and the nearest ones it does. */
const NEAREST: Record<string, string> = {
  ɓ: "b",
  Ɓ: "B",
  ɗ: "d",
  Ɗ: "D",
  ƙ: "k",
  Ƙ: "K",
  ƴ: "y",
  Ƴ: "Y",
  "\u2060": "",
};
const LEVELS: Record<Severity, [wash: Ink, text: Ink]> = {
  critical: ["risk", "paper"],
  high: ["riskWash", "risk"],
  watch: ["amberWash", "amber"],
};

/** `home` is the address of the app, which every reference in the report links to. */
export async function draw(r: Report, home: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create(),
    { TEXT, STRONG, NARROW } = await import("./fonts");
  doc.registerFontkit(fontkit);
  const faces: Record<Face, PDFFont> = {
      text: await doc.embedFont(TEXT, { subset: true }),
      strong: await doc.embedFont(STRONG, { subset: true }),
      narrow: await doc.embedFont(NARROW, { subset: true }),
    },
    known = new Set(faces.text.getCharacterSet()),
    has = (c: string) => known.has(c.codePointAt(0)!),
    /** Text with only letters the font has. An accent it lacks is dropped, and anything else becomes a question mark. */
    printable = (said: string) =>
      [...said.normalize("NFC").replace(/\s+/g, " ")]
        .map((c) => {
          if (has(c)) return c;
          if (c in NEAREST) return NEAREST[c];
          const bare = [...c.normalize("NFKD")].filter((x) => has(x) && !/\p{M}/u.test(x)).join("");
          return bare || (/\p{M}|\p{Cf}/u.test(c) ? "" : "?");
        })
        .join(""),
    wide = (t: string, f: Face, size: number) => faces[f].widthOfTextAtSize(t, size),
    pages: PDFPage[] = [];
  let page!: PDFPage,
    y = 0;

  /* ---- Marks on the page ---- */
  const open = () => {
      page = doc.addPage([W, H]);
      pages.push(page);
      y = TOP;
    },
    /** Starts a new page when what comes next does not fit on this one. */
    need = (height: number) => {
      if (y > TOP && y + height > BOTTOM) open();
    },
    put = (t: string, x: number, base: number, f: Face, size: number, ink: Ink) => {
      if (t) page.drawText(t, { x, y: H - base, font: faces[f], size, color: INKS[ink] });
    },
    fill = (x: number, top: number, w: number, h: number, ink: Ink) =>
      page.drawRectangle({ x, y: H - top - h, width: w, height: h, color: INKS[ink] }),
    rule = (x: number, top: number, to: number, ink: Ink, thickness = 0.5) =>
      page.drawLine({ start: { x, y: H - top }, end: { x: to, y: H - top }, thickness, color: INKS[ink] }),
    link = (x: number, top: number, w: number, h: number, to: string | Place, on = page) =>
      on.node.addAnnot(
        doc.context.register(
          doc.context.obj({
            Type: "Annot",
            Subtype: "Link",
            Rect: [x, H - top - h, x + w, H - top],
            Border: [0, 0, 0],
            ...(typeof to === "string"
              ? { A: { Type: "Action", S: "URI", URI: PDFString.of(to) } }
              : { Dest: spot(to) }),
          }),
        ),
      );
  type Place = { page: PDFPage; top: number };
  const spot = (p: Place) => [p.page.ref, PDFName.of("XYZ"), null, H - Math.max(0, p.top - 14), null];

  /* ---- Setting text ---- */
  /** Breaks text into lines. A word may change letters halfway, so words are found across the runs. */
  const lay = (runs: Run[], width: number): Line[] => {
      const words: { bits: Run[]; gap: Run | null }[] = [];
      let bits: Run[] = [],
        gap: Run | null = null;
      const end = () => {
        if (bits.length) {
          words.push({ bits, gap });
          [bits, gap] = [[], null];
        }
      };
      for (const run of runs)
        for (const part of printable(run.t).split(/( )/)) {
          if (part === " ") {
            end();
            gap = { ...run, t: " ", to: undefined };
          } else if (part) bits.push({ ...run, t: part });
        }
      end();
      const lines: Line[] = [{ runs: [], w: 0 }],
        add = (b: Run) => {
          const line = lines.at(-1)!,
            before = line.runs.at(-1),
            w = wide(b.t, b.f, b.size);
          // Neighbours that look the same become one, so the text can be copied out of the file in whole lines.
          if (before && before.f === b.f && before.size === b.size && before.ink === b.ink && before.to === b.to) {
            before.t += b.t;
            before.w += w;
          } else line.runs.push({ ...b, x: line.w, w });
          line.w += w;
        };
      for (const word of words) {
        const size = word.bits.reduce((a, b) => a + wide(b.t, b.f, b.size), 0),
          space = word.gap ? wide(" ", word.gap.f, word.gap.size) : 0;
        if (lines.at(-1)!.w && lines.at(-1)!.w + space + size > width) lines.push({ runs: [], w: 0 });
        else if (word.gap && lines.at(-1)!.w) add(word.gap);
        if (size <= width) word.bits.forEach(add);
        // One long word without a space, such as an address: it breaks wherever the line ends.
        else
          for (const b of word.bits)
            for (const c of b.t) {
              if (lines.at(-1)!.w + wide(c, b.f, b.size) > width) lines.push({ runs: [], w: 0 });
              add({ ...b, t: c });
            }
      }
      return lines;
    },
    /** Puts one line on the page with its links. */
    set = (line: Line, x: number, base: number) => {
      for (const p of line.runs) {
        put(p.t, x + p.x, base, p.f, p.size, p.ink);
        if (p.to) {
          const lead = p.t.length - p.t.trimStart().length ? wide(" ", p.f, p.size) : 0;
          rule(x + p.x + lead, base + 1.6, x + p.x + p.w, "foam", 0.6);
          link(x + p.x + lead, base - p.size, p.w - lead, p.size * 1.35, p.to);
        }
      }
    },
    baseOf = (top: number, lead: number, size: number) => top + (lead - size) / 2 + size * 0.8,
    /** Lines of text from where the page has got to. One line is never left alone at the foot or the head of a page. */
    lines = (all: Line[], x: number, lead: number, size: number) => {
      all.forEach((line, i) => {
        need(i === 0 ? Math.min(all.length, 2) * lead : all.length - i === 2 ? 2 * lead : lead);
        set(line, x, baseOf(y, lead, size));
        y += lead;
      });
    },
    leads = (name: string) => (r.links[name] ? home + r.links[name] : undefined),
    names = Object.keys(r.links),
    /** A statement with every transaction it names as a link. Ones it rests on but does not name come after it. */
    said = (c: Claim, size: number, f: Face = "text", ink: Ink = "text", most = 6): Run[] => {
      const parts = pieces(c.text, names),
        named = new Set(parts.flatMap((p) => (typeof p === "string" ? [] : [p.ref]))),
        ref = (t: string): Run => ({ t, f: "strong", size: size * 0.93, ink: "link", to: leads(t) });
      return [
        ...parts.map((p): Run => (typeof p === "string" ? { t: p, f, size, ink } : ref(p.ref))),
        ...c.refs
          .filter((x) => r.links[x] && !named.has(x))
          .slice(0, most)
          .flatMap((x) => [{ t: " ", f, size, ink } satisfies Run, ref(x)]),
      ];
    },
    /** The largest size at which one line of text still fits. */
    fitting = (t: string, f: Face, size: number, width: number, least = 7) => {
      const now = wide(t, f, size);
      return now <= width ? size : Math.max(least, (size * width) / now);
    };

  /* ---- The parts of a section ---- */
  const badge = (level: Severity, x: number, top: number) => {
      const [wash, ink] = LEVELS[level],
        t = LEVEL[level],
        w = wide(t, "strong", 7.8) + 11;
      page.drawSvgPath(`M2 0H${w - 2}Q${w} 0 ${w} 2V10.5Q${w} 12.5 ${w - 2} 12.5H2Q0 12.5 0 10.5V2Q0 0 2 0Z`, {
        x,
        y: H - top,
        color: INKS[wash],
      });
      put(t, x + 5.5, top + 9.1, "strong", 7.8, ink);
    },
    drawing = (d: Drawing, x: number, top: number) => {
      for (const s of d.shapes) {
        if ("text" in s) {
          const f = s.strong ? "strong" : "text",
            t = printable(s.text),
            w = wide(t, f, s.size);
          put(t, x + s.x - (s.align === "right" ? w : s.align === "middle" ? w / 2 : 0), top + s.y, f, s.size, s.ink);
        } else
          page.drawSvgPath(s.path, {
            x,
            y: H - top,
            ...(s.fill && { color: INKS[s.fill], opacity: s.alpha ?? 1 }),
            ...(s.line && {
              borderColor: INKS[s.line],
              borderWidth: s.width ?? 0.5,
              ...(s.dash && { borderDashArray: s.dash }),
            }),
          });
      }
    },
    caption = (kind: "Table" | "Figure", no: number, title: string) => {
      const base = y + 9;
      put(`${kind} ${no}`, SIDE, base, "strong", 8.6, "water");
      const all = lay([{ t: title, f: "strong", size: 8.6, ink: "text" }], WIDE - 52);
      all.forEach((l, i) => set(l, SIDE + 48, base + i * 11));
      y += 6 + all.length * 11;
    };

  const PAD = 5,
    CELL = 8.6,
    ROW = 11.6;
  /** A table in lines, before any of it is drawn. */
  function inLines(b: Table) {
    const all = b.columns.reduce((a, c) => a + c.width, 0),
      cols = b.columns.map((c, i) => ({
        ...c,
        x: SIDE + (WIDE * b.columns.slice(0, i).reduce((a, x) => a + x.width, 0)) / all,
        w: (WIDE * c.width) / all,
      })),
      named = b.columns.some((c) => c.label),
      cellsOf = (row: Cell[], strong: boolean) =>
        cols.map((c, i) => {
          const cell = typeof row[i] === "string" ? { text: row[i] as string } : (row[i] as Exclude<Cell, string>),
            heavy = strong || cell.strong || cell.tone === "risk" || !!cell.ref,
            run: Run = {
              t: cell.text,
              f: heavy ? "strong" : "text",
              size: CELL,
              ink: cell.tone === "risk" ? "risk" : cell.tone === "quiet" ? "quiet" : cell.ref ? "link" : "text",
              to: cell.ref && leads(cell.ref),
            };
          return { cell, lines: cell.level ? [] : lay([run], c.w - 2 * PAD) };
        }),
      heightOf = (cells: ReturnType<typeof cellsOf>) => Math.max(1, ...cells.map((c) => c.lines.length)) * ROW + 7,
      head = named ? cols.map((c) => lay([{ t: c.label, f: "strong", size: 7.8, ink: "quiet" }], c.w - 2 * PAD)) : [],
      headHeight = named ? Math.max(...head.map((h) => h.length)) * 10 + 8 : 0,
      rows = b.rows.map((x) => cellsOf(x, false)),
      total = b.total && cellsOf(b.total, true),
      heights = rows.map(heightOf),
      ending = (total ? heightOf(total) : 0) + (b.note ? 14 : 0),
      whole = 20 + headHeight + sum(heights) + ending;
    return {
      cols,
      named,
      head,
      headHeight,
      rows,
      total,
      heightOf,
      heights,
      ending,
      // A short table stays in one piece. A long one starts with three rows at least.
      start: whole <= 230 ? whole : 20 + headHeight + sum(heights.slice(0, 3)),
    };
  }
  function table(b: Table) {
    const { cols, named, head, headHeight, rows, total, heightOf, heights, ending, start } = inLines(b),
      heading = () => {
        if (!named) {
          rule(SIDE, y, SIDE + WIDE, "axis", 0.6);
          return;
        }
        fill(SIDE, y, WIDE, headHeight, "wash");
        head.forEach((h, i) => {
          const c = cols[i];
          h.forEach((l, n) =>
            // Headings of one line stand on the same line as the last one of a longer heading.
            set(
              l,
              c.right ? c.x + c.w - PAD - l.w : c.x + PAD,
              baseOf(y + 4 + (Math.max(...head.map((x) => x.length)) - h.length + n) * 10, 10, 7.8),
            ),
          );
        });
        y += headHeight;
        rule(SIDE, y, SIDE + WIDE, "axis", 0.6);
      },
      row = (cells: (typeof rows)[number]) => {
        cells.forEach(({ cell, lines }, i) => {
          const c = cols[i];
          if (cell.level) return badge(cell.level, c.x + PAD, y + 3);
          if (cell.bar) {
            const room = c.w - 2 * PAD - 40;
            fill(c.x + PAD, y + 6.6, room, 5, "track");
            fill(
              c.x + PAD,
              y + 6.6,
              Math.max(0.8, (room * Math.min(100, cell.bar.percent)) / 100),
              5,
              cell.bar.kind === "credit" ? "water" : "buoy",
            );
          }
          lines.forEach((l, n) =>
            set(l, c.right ? c.x + c.w - PAD - l.w : c.x + PAD, baseOf(y + 3.5 + n * ROW, ROW, CELL)),
          );
        });
        y += heightOf(cells);
      };
    need(start);
    caption("Table", b.no, b.title);
    heading();
    rows.forEach((cells, i) => {
      const last = i === rows.length - 1,
        left = sum(heights.slice(i)) + ending;
      // Three rows or more go over to the next page, never one or two alone.
      if (y + heights[i] > BOTTOM || (y + left > BOTTOM && i > 2 && i === rows.length - 3)) {
        open();
        put(`Table ${b.no}, continued`, SIDE, y + 9, "strong", 8.6, "quiet");
        y += 17;
        heading();
      }
      row(cells);
      if (!last || !total) rule(SIDE, y, SIDE + WIDE, "line");
    });
    if (total) {
      rule(SIDE, y, SIDE + WIDE, "text", 0.8);
      row(total);
    }
    if (b.note) {
      y += 3;
      lines(lay([{ t: b.note, f: "text", size: 8, ink: "quiet" }], WIDE), SIDE, 11, 8);
    }
    y += 17;
  }

  type Figure = Extract<Block, { is: "balance" | "flows" }>;
  const chart = (b: Figure) => (b.is === "balance" ? balanceDrawing(b.balance, WIDE) : flowDrawing(b.flows, WIDE));
  function figure(b: Figure) {
    const d = chart(b);
    need(d.height + 24);
    caption("Figure", b.no, b.title);
    y += 3;
    drawing(d, SIDE, y);
    y += d.height + 18;
  }

  const SIZE = 9.8,
    LEAD = 15,
    /** How much room a list of questions takes. A short one stays in one piece. */
    asked = (b: Extract<Block, { is: "questions" }>) =>
      b.items.reduce((a, c) => a + lay(said(c, SIZE), TEXT_WIDE).length * LEAD + 6, 0),
    /** Each term and what it means, in lines. */
    meanings = (b: Extract<Block, { is: "terms" }>) =>
      b.items.map(([term, meaning]) => {
        const left = lay([{ t: term, f: "strong", size: 9, ink: "text" }], 132),
          right = lay([{ t: meaning, f: "text", size: 9, ink: "text" }], WIDE - 150);
        return { left, right, height: Math.max(left.length, right.length) * 13 + 9 };
      }),
    /** The room that a part and what follows it at once need. Headings ask for it, so that none stands alone at the foot. */
    start = (all: Block[], i = 0): number => {
      const b = all[i];
      if (!b) return 0;
      if (b.is === "heading") return 24 + start(all, i + 1);
      if (b.is === "table") return inLines(b).start;
      if (b.is === "balance" || b.is === "flows") return chart(b).height + 24;
      if (b.is === "questions") return Math.min(asked(b), 220);
      // A list of terms stays in one piece.
      if (b.is === "terms") return Math.min(sum(meanings(b).map((m) => m.height)), 400);
      return b.is === "findings" ? 110 : 70;
    };
  function block(b: Block, i: number, all: Block[]) {
    if (b.is === "table") return table(b);
    if (b.is === "balance" || b.is === "flows") return figure(b);
    if (b.is === "heading") {
      need(start(all, i));
      y += 4;
      lines(lay([{ t: b.text, f: "strong", size: 11.5, ink: "text" }], TEXT_WIDE), SIDE, 16, 11.5);
      y += 4;
      return;
    }
    if (b.is === "text") {
      for (const c of b.said) {
        lines(lay(said(c, SIZE), TEXT_WIDE), SIDE, LEAD, SIZE);
        y += 7;
      }
      y += b.said.length ? 7 : 0;
      return;
    }
    if (b.is === "terms") {
      need(start(all, i));
      meanings(b).forEach(({ left, right, height }, n) => {
        need(height);
        if (n) rule(SIDE, y, SIDE + WIDE, "line");
        left.forEach((l, at) => set(l, SIDE, baseOf(y + 4.5 + at * 13, 13, 9)));
        right.forEach((l, at) => set(l, SIDE + 150, baseOf(y + 4.5 + at * 13, 13, 9)));
        y += height;
      });
      y += 8;
      return;
    }
    if (b.is === "questions") need(Math.min(asked(b), 220));
    // Findings, recommendations and questions: what kind it is at the left, and the words beside it.
    const LEFT = b.is === "findings" && !b.items.some((i) => i.level || i.when) ? 0 : b.is === "questions" ? 24 : 62;
    (b.items as (Partial<Item> & Claim)[]).forEach(({ title, level, when, ...item }, i) => {
      const head = title ? lay([{ t: title, f: "strong", size: 10.6, ink: "text" }], TEXT_WIDE - LEFT + 35) : [],
        body = lay(said(item, SIZE), Math.min(TEXT_WIDE, WIDE - LEFT));
      // A short one stays in one piece.
      need(Math.min(head.length * 15 + body.length * LEAD, 110));
      if (level) badge(level, SIDE, y + 1);
      if (when) {
        put(String(i + 1), SIDE, y + 12.5, "narrow", 15, "water");
        put(WHEN[when], SIDE + 14, y + 11, "strong", 7.8, "quiet");
      }
      if (b.is === "questions") put(`${i + 1}.`, SIDE, baseOf(y, LEAD, SIZE), "strong", SIZE, "water");
      lines(head, SIDE + LEFT, 15, 10.6);
      if (head.length) y += 1;
      lines(body, SIDE + LEFT, LEAD, SIZE);
      y += b.is === "questions" ? 6 : 11;
    });
    y += 5;
  }

  /* ---- The first page ---- */
  const about = r.about === "company" ? "Company monitoring report" : "Portfolio monitoring report",
    of = r.about === "company" ? r.title : r.institution,
    days = period(r.from, r.to),
    BAND = 226;
  open();
  fill(0, 0, W, BAND, "deep");
  // The balance over time, as a water level along the foot of the band.
  const level = r.wave.map((v, i) => `${i ? "L" : "M"}${(i * W) / (r.wave.length - 1)} ${64 - v * 52}`).join("");
  page.drawSvgPath(`${level}L${W} 64L0 64Z`, { x: 0, y: H - BAND + 64, color: INKS.deep2 });
  page.drawSvgPath(level, { x: 0, y: H - BAND + 64, borderColor: INKS.water, borderWidth: 1.1 });
  put(printable(r.institution), SIDE, 50, "strong", 10.5, "paper");
  put("Waterline", W - SIDE - wide("Waterline", "narrow", 13), 50, "narrow", 13, "foam");
  put(about, SIDE, 92, "strong", 10.5, "foam");
  const title = printable(r.title),
    large = fitting(title, "narrow", 36, WIDE, 22),
    titled = lay([{ t: title, f: "narrow", size: large, ink: "paper" }], WIDE).slice(0, 2);
  titled.forEach((l, i) => set(l, SIDE - 1, 126 + (large - 36) * 0.6 + i * large * 1.04));
  put(days, SIDE, 146 + (titled.length - 1) * large * 0.9, "text", 11.5, "deepText");

  y = BAND + 24;
  const conclusion = lay(said(r.headline, 14, "strong", "text", 3), WIDE),
    small = conclusion.length > 5;
  lines(
    small ? lay(said(r.headline, 11, "strong", "text", 3), WIDE) : conclusion,
    SIDE,
    small ? 16 : 20,
    small ? 11 : 14,
  );
  y += 16;
  r.glance.forEach((s, i) => {
    const each = WIDE / 4,
      x = SIDE + (i % 4) * each,
      top = y + Math.floor(i / 4) * 60,
      value = printable(s.value);
    if (i % 4 === 0) rule(SIDE, top, SIDE + WIDE, "line");
    put(printable(s.label), x, top + 15.5, "text", fitting(s.label, "text", 8, each - 8), "quiet");
    put(value, x, top + 33, "narrow", fitting(value, "narrow", 15, each - 10), s.tone === "risk" ? "risk" : "text");
    put(printable(s.note), x, top + 46, "text", fitting(s.note, "text", 8, each - 8), "quiet");
  });
  y += Math.ceil(r.glance.length / 4) * 60;
  rule(SIDE, y, SIDE + WIDE, "line");
  const under = y + 26,
    cover = page;

  /* ---- Every section ---- */
  const marks: { title: string; no: string; at: Place; on: number }[] = [];
  open();
  for (const s of r.sections) {
    const appendix = /\D/.test(s.no),
      no = appendix ? `Appendix ${s.no}` : s.no,
      heading = printable(s.title);
    if (y > TOP) y += 16;
    need(52 + start(s.blocks));
    if (y > TOP) {
      rule(SIDE, y, SIDE + WIDE, "axis", 0.6);
      y += 20;
    }
    marks.push({ title: `${no}  ${heading}`, no: s.no, at: { page, top: y }, on: pages.length });
    const size = fitting(heading, "narrow", 19, WIDE - 80, 13);
    put(no, SIDE, y + 15, "narrow", appendix ? 12 : 19, "water");
    put(heading, SIDE + (appendix ? wide(no, "narrow", 12) + 10 : 26), y + 15, "narrow", size, "text");
    y += 32;
    s.blocks.forEach(block);
  }

  /* ---- What is only known at the end: the contents, and how many pages there are ---- */
  page = cover;
  const half = WIDE * 0.56;
  put("Contents", SIDE, under, "strong", 10.6, "text");
  r.sections.forEach((s, i) => {
    const base = under + 19 + i * 15.6,
      { at, on } = marks[i],
      number = String(on);
    put(s.no, SIDE, base, "strong", 9.2, "water");
    const name = printable(s.title),
      size = fitting(name, "text", 9.2, half - 62);
    put(name, SIDE + 20, base, "text", size, "text");
    const from = SIDE + 20 + wide(name, "text", size) + 6,
      to = SIDE + half - 24 - wide(number, "text", 9.2) - 6;
    if (to > from)
      page.drawLine({
        start: { x: from, y: H - base },
        end: { x: to, y: H - base },
        thickness: 0.6,
        color: INKS.axis,
        dashArray: [0.6, 3],
      });
    put(number, SIDE + half - 24 - wide(number, "text", 9.2), base, "text", 9.2, "text");
    link(SIDE, base - 11, half - 24, 15.6, at);
  });
  const c = r.words.checks,
    facts: [string, string][] = [
      ["Prepared", `${moment(r.at)}, by ${r.by}`],
      ["Figures up to", moment(r.upTo)],
      [
        "Words",
        r.words.by === "ai"
          ? `Written by AI (${r.words.model}) from figures the app worked out`
          : "Put together by fixed rules from figures the app worked out, without AI",
      ],
      ...(r.words.by === "ai"
        ? [
            [
              "Checked",
              `${count(c.figures, "figure")} and ${count(c.references, "reference")} looked up in the records. ${c.removed.length ? `${count(c.removed.length, "statement")} taken out` : "Nothing had to be taken out"}`,
            ] satisfies [string, string],
          ]
        : []),
    ];
  put("About this report", SIDE + half, under, "strong", 10.6, "text");
  let down = under + 8;
  for (const [label, value] of facts) {
    put(label, SIDE + half, down + 11, "text", 8, "quiet");
    const all = lay([{ t: value, f: "text", size: 9.2, ink: "text" }], WIDE - half);
    all.forEach((l, i) => set(l, SIDE + half, down + 23.5 + i * 12.5));
    down += 21 + all.length * 12.5;
  }
  pages.forEach((p, i) => {
    page = p;
    const right = `Page ${i + 1} of ${pages.length}`,
      left = printable(`${of}, ${about[0].toLowerCase()}${about.slice(1)}, ${days}`);
    rule(SIDE, H - 46, SIDE + WIDE, "line");
    put(left, SIDE, H - 32, "text", fitting(left, "text", 8, WIDE - 80), "quiet");
    put(right, W - SIDE - wide(right, "text", 8), H - 32, "text", 8, "quiet");
  });

  /* ---- For the program that opens it ---- */
  doc.setTitle(`${of}: ${about[0].toLowerCase()}${about.slice(1)}, ${days}`, { showInWindowTitleBar: true });
  doc.setAuthor(`${r.by}, ${r.institution}`);
  doc.setSubject(r.headline.text);
  doc.setLanguage("en-GB");
  doc.setCreator("Waterline");
  doc.setProducer("Waterline");
  doc.setCreationDate(new Date(r.at));
  doc.setModificationDate(new Date(r.at));
  const root = doc.context.nextRef(),
    refs = marks.map(() => doc.context.nextRef());
  marks.forEach((m, i) =>
    doc.context.assign(
      refs[i],
      doc.context.obj({
        Title: PDFHexString.fromText(m.title),
        Parent: root,
        ...(i > 0 && { Prev: refs[i - 1] }),
        ...(i < refs.length - 1 && { Next: refs[i + 1] }),
        Dest: spot(m.at),
      }),
    ),
  );
  doc.context.assign(
    root,
    doc.context.obj({ Type: "Outlines", First: refs[0], Last: refs[refs.length - 1], Count: refs.length }),
  );
  doc.catalog.set(PDFName.of("Outlines"), root);
  return doc.save();
}
