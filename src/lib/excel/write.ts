import { Zipped } from "./zip";

/**
 * Writes Excel workbooks. An .xlsx file is a ZIP of XML files. The rows go into the ZIP as they are written and are not
 * kept, because this runs in 128 MB of memory, and a year of a busy company's transactions has to fit.
 */

export type Font = { size?: number; bold?: boolean; italic?: boolean; underline?: boolean; color?: string };
type Line = { style: "thin" | "medium" | "hair" | "thick"; color: string };
export type Style = Font & {
  fill?: string;
  /** How a number or a date is shown. */ format?: string;
  align?: "left" | "center" | "right";
  middle?: boolean;
  top?: boolean;
  wrap?: boolean;
  indent?: number;
  line?: { top?: Line; bottom?: Line; left?: Line; right?: Line };
};
/**
 * What is in a cell. Text always stays text, whatever it starts with, so nothing in a bank's email can run as a formula.
 * A formula comes with its result, for programs that show a file without working it out.
 */
export type Value = string | number | null | { formula: string; is: string | number };
export type Cell = { value?: Value; style?: Style } | null;

export const FONT = "Calibri";
const NS = "http://schemas.openxmlformats.org",
  MAIN = `${NS}/spreadsheetml/2006/main`,
  REL = `${NS}/officeDocument/2006/relationships`,
  HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** Characters that no XML file may hold. An email can have them. */
const NOT_XML =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const MARKS: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
export const xml = (s: string) => s.replace(NOT_XML, "").replace(/[&<>"]/g, (c) => MARKS[c]);
/** Text for a cell. Excel reads "_x0041_" as the letter A, so a real one is written in a way that stays as it is. */
const said = (s: string) =>
  xml(
    s
      .replace(/\r\n?/g, "\n")
      .replace(/_(?=x[0-9a-f]{4}_)/gi, "_x005F_")
      .slice(0, 32_000),
  );
/** Text inside a formula. */
export const quoted = (s: string) => `"${s.replaceAll('"', '""')}"`;
/** Text that opens a page of the app. Excel takes at most 255 characters for each part. */
export const linked = (address: string, text: string): Value =>
  /^https?:\/\//.test(address) && address.length < 250 && text.length < 250
    ? { formula: `HYPERLINK(${quoted(address)},${quoted(text)})`, is: text }
    : text;

/** 1 is A, 27 is AA. */
export function letters(n: number) {
  let out = "";
  for (; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
  return out;
}
export const at = (row: number, column: number) => `${letters(column)}${row}`;
/** A block of cells that stays put when the formula is copied: $B$9:$B$190. */
export const fixed = (column: number, first: number, last = first) =>
  `$${letters(column)}$${first}${last === first ? "" : `:$${letters(column)}$${last}`}`;
/** Excel counts days from the end of 1899. */
export const serial = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 864e5) + 25_569;

const argb = (hex: string) => `FF${hex.replace("#", "").toUpperCase()}`;

/** Every look that is used, once each. A cell only holds its number. */
class Styles {
  private readonly fonts = new Map<string, number>();
  private readonly fills = new Map<string, number>();
  private readonly borders = new Map<string, number>();
  private readonly formats = new Map<string, number>();
  private readonly looks = new Map<string, number>();
  private readonly known = new WeakMap<Style, number>();
  private readonly changes: string[] = [];
  constructor() {
    // Excel measures the width of columns with the first font. The usual one gives the usual widths.
    this.put(this.fonts, this.font({ size: 11 }));
    this.put(this.fills, '<fill><patternFill patternType="none"/></fill>');
    this.put(this.fills, '<fill><patternFill patternType="gray125"/></fill>');
    this.of({});
  }
  private put(into: Map<string, number>, what: string) {
    if (!into.has(what)) into.set(what, into.size);
    return into.get(what)!;
  }
  private font(f: Font) {
    return `<font>${f.bold ? "<b/>" : ""}${f.italic ? "<i/>" : ""}${f.underline ? "<u/>" : ""}<sz val="${
      f.size ?? 10
    }"/><color rgb="${argb(f.color ?? "0b2632")}"/><name val="${FONT}"/><family val="2"/></font>`;
  }
  private border(l: Style["line"] = {}) {
    const side = (name: "left" | "right" | "top" | "bottom") =>
      l[name] ? `<${name} style="${l[name].style}"><color rgb="${argb(l[name].color)}"/></${name}>` : `<${name}/>`;
    return `<border>${side("left")}${side("right")}${side("top")}${side("bottom")}<diagonal/></border>`;
  }
  of(s: Style): number {
    const had = this.known.get(s);
    if (had !== undefined) return had;
    const font = this.put(this.fonts, this.font(s)),
      fill = s.fill
        ? this.put(
            this.fills,
            `<fill><patternFill patternType="solid"><fgColor rgb="${argb(s.fill)}"/><bgColor indexed="64"/></patternFill></fill>`,
          )
        : 0,
      border = this.put(this.borders, this.border(s.line)),
      // Numbers from 164 up are free for formats of our own.
      format = s.format ? 164 + this.put(this.formats, s.format) : 0,
      align = [
        s.align && `horizontal="${s.align}"`,
        `vertical="${s.top ? "top" : s.middle === false ? "bottom" : "center"}"`,
        s.wrap && 'wrapText="1"',
        s.indent && `indent="${s.indent}"`,
      ].filter(Boolean),
      look = this.put(
        this.looks,
        `<xf numFmtId="${format}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${align.join(" ")}/></xf>`,
      );
    this.known.set(s, look);
    return look;
  }
  /** A change of look that depends on what is in a cell, or that a table makes by itself. */
  change(s: Pick<Style, "bold" | "color" | "fill" | "line">) {
    const line = s.line,
      side = (name: "left" | "right" | "top" | "bottom") =>
        line?.[name] ? `<${name} style="${line[name].style}"><color rgb="${argb(line[name].color)}"/></${name}>` : "";
    this.changes.push(
      `<dxf>${
        s.bold || s.color
          ? `<font>${s.bold ? "<b/>" : ""}${s.color ? `<color rgb="${argb(s.color)}"/>` : ""}</font>`
          : ""
      }${s.fill ? `<fill><patternFill patternType="solid"><fgColor rgb="${argb(s.fill)}"/><bgColor rgb="${argb(s.fill)}"/></patternFill></fill>` : ""}${
        line ? `<border>${side("left")}${side("right")}${side("top")}${side("bottom")}</border>` : ""
      }</dxf>`,
    );
    return this.changes.length - 1;
  }
  text(tables: string) {
    const all = (name: string, of: Map<string, number>) =>
      `<${name} count="${of.size}">${[...of.keys()].join("")}</${name}>`;
    return `${HEAD}<styleSheet xmlns="${MAIN}">${
      this.formats.size
        ? `<numFmts count="${this.formats.size}">${[...this.formats]
            .map(([f, n]) => `<numFmt numFmtId="${164 + n}" formatCode="${xml(f)}"/>`)
            .join("")}</numFmts>`
        : ""
    }${all("fonts", this.fonts)}${all("fills", this.fills)}${all("borders", this.borders)}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${all(
      "cellXfs",
      this.looks,
    )}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="${
      this.changes.length
    }">${this.changes.join("")}</dxfs>${tables}</styleSheet>`;
  }
}

/** A chart that Excel draws itself from the cells, so it follows them. */
export type Chart = {
  /** Read aloud in place of the picture. */ about: string;
  labels: { from: string; are: (string | number)[]; format?: string };
  series: {
    name: string;
    from: string;
    are: number[];
    color: string;
    as: "column" | "area" | "line";
    dashed?: boolean;
  }[];
  top: number;
  step: number;
  low: number;
  /** How the numbers on the axis are shown. */ format: string;
  /** Where it goes: rows and columns from the top left corner of one cell to that of another. */
  place: { from: [row: number, column: number]; to: [row: number, column: number] };
};
/** A picture, some pixels in from the top left corner of a cell. */
export type Picture = {
  png: Uint8Array;
  row: number;
  column: number;
  x: number;
  y: number;
  width: number;
  height: number;
  about: string;
};

/** One sheet. Rows have to come from the top down, because each goes into the file at once. */
export class Sheet {
  private buffer: string[] = [];
  private row = 0;
  private readonly merged: string[] = [];
  private readonly bars: { ref: string; color: string; id: string }[] = [];
  private readonly conditions: { ref: string; formula: string; change: number }[] = [];
  private readonly plainText: string[] = [];
  readonly charts: Chart[] = [];
  readonly pictures: Picture[] = [];
  table: { name: string; ref: string; columns: string[] } | null = null;
  /** The rows that come back at the top of every printed page. */ repeat: [first: number, last: number] | null = null;
  private wide = 1;
  constructor(
    readonly book: Workbook,
    readonly name: string,
    readonly look: {
      /** The width of each column, in characters. */ widths: number[];
      tab: string;
      /** Rows that stay in place while the rest scrolls. */ frozen?: number;
      footer: string;
      /** On paper, everything on one page. */ onePage?: boolean;
      /** On paper that stands upright. */ upright?: boolean;
    },
    private readonly file: ReturnType<Zipped["add"]>,
  ) {
    const top = look.frozen ?? 0;
    this.write(
      `${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><sheetPr><tabColor rgb="${argb(
        look.tab,
      )}"/><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0"${
        book.sheets.length ? "" : ' tabSelected="1"'
      } zoomScaleNormal="100" workbookViewId="0">${
        top
          ? `<pane ySplit="${top}" topLeftCell="A${top + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="B${top + 1}" sqref="B${top + 1}"/>`
          : ""
      }</sheetView></sheetViews><sheetFormatPr defaultRowHeight="16" customHeight="1"/><cols>${look.widths
        .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
        .join("")}</cols><sheetData>`,
    );
  }
  private write(s: string) {
    this.buffer.push(s);
    if (this.buffer.length >= 400) this.flush();
  }
  private flush(last = false) {
    this.file(this.buffer.join(""), last);
    this.buffer = [];
  }
  /** The number of the last row that was written. */
  get at() {
    return this.row;
  }
  /** Adds a row and gives its number. Cells start in column A. */
  add(cells: Cell[], height?: number) {
    const n = ++this.row;
    this.wide = Math.max(this.wide, cells.length);
    this.write(
      `<row r="${n}"${height ? ` ht="${height}" customHeight="1"` : ""}>${cells.map((c, i) => (c ? this.cell(c, at(n, i + 1)) : "")).join("")}</row>`,
    );
    return n;
  }
  /** Leaves some rows empty. */
  skip(height = 10, times = 1) {
    for (let i = 0; i < times; i++) this.add([], height);
  }
  private cell({ value, style }: NonNullable<Cell>, ref: string) {
    const s = style ? ` s="${this.book.styles.of(style)}"` : "";
    if (value === null || value === undefined || value === "") return s && `<c r="${ref}"${s}/>`;
    if (typeof value === "string") return `<c r="${ref}"${s} t="s"><v>${this.book.word(value)}</v></c>`;
    if (typeof value === "number") return `<c r="${ref}"${s}><v>${value}</v></c>`;
    const text = typeof value.is === "string";
    return `<c r="${ref}"${s}${text ? ' t="str"' : ""}><f>${xml(value.formula)}</f><v>${text ? said(value.is as string) : value.is}</v></c>`;
  }
  /** Makes one cell of several. */
  merge(row: number, first: number, last: number, toRow = row) {
    if (first !== last || toRow !== row) this.merged.push(`${at(row, first)}:${at(toRow, last)}`);
  }
  /** Draws a bar in each cell, from nothing at 0 to full at 1. */
  bar(ref: string, color: string) {
    this.bars.push({ ref, color, id: this.book.nextId() });
  }
  /** Changes how cells look when something is true of them. */
  when(ref: string, formula: string, change: Parameters<Styles["change"]>[0]) {
    this.conditions.push({ ref, formula, change: this.book.styles.change(change) });
  }
  /** Numbers in these cells are names, such as a bank's reference. Excel need not warn about them. */
  namesIn(ref: string) {
    this.plainText.push(ref);
  }
  /** Writes what comes after the rows. */
  close(parts: { drawing: boolean; table: boolean }) {
    let order = 0;
    const x14 = "http://schemas.microsoft.com/office/spreadsheetml/2009/9/main";
    this.write("</sheetData>");
    if (this.merged.length)
      this.write(
        `<mergeCells count="${this.merged.length}">${this.merged.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>`,
      );
    for (const c of this.conditions)
      this.write(
        `<conditionalFormatting sqref="${c.ref}"><cfRule type="expression" dxfId="${c.change}" priority="${++order}"><formula>${xml(c.formula)}</formula></cfRule></conditionalFormatting>`,
      );
    for (const b of this.bars)
      this.write(
        `<conditionalFormatting sqref="${b.ref}"><cfRule type="dataBar" priority="${++order}"><dataBar showValue="0"><cfvo type="num" val="0"/><cfvo type="num" val="1"/><color rgb="${argb(
          b.color,
        )}"/></dataBar><extLst><ext xmlns:x14="${x14}" uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}"><x14:id>${b.id}</x14:id></ext></extLst></cfRule></conditionalFormatting>`,
      );
    this.write(
      `<printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.45" bottom="0.6" header="0.2" footer="0.3"/><pageSetup paperSize="9" orientation="${
        this.look.upright ? "portrait" : "landscape"
      }" fitToWidth="1" fitToHeight="${this.look.onePage ? 1 : 0}"/><headerFooter><oddFooter>${xml(
        // "&" starts a code in a footer, so a real one is written twice.
        `&L&8&K435D6A${this.look.footer.replaceAll("&", "&&").slice(0, 180)}&R&8&K435D6APage &P of &N`,
      )}</oddFooter></headerFooter>`,
    );
    if (this.plainText.length)
      this.write(
        `<ignoredErrors>${this.plainText.map((r) => `<ignoredError sqref="${r}" numberStoredAsText="1"/>`).join("")}</ignoredErrors>`,
      );
    if (parts.drawing) this.write('<drawing r:id="rId1"/>');
    if (parts.table) this.write(`<tableParts count="1"><tablePart r:id="rId2"/></tableParts>`);
    // The bars again, for Excel from 2010 on: in one flat colour, on the same scale in every cell.
    if (this.bars.length)
      this.write(
        `<extLst><ext xmlns:x14="${x14}" uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}"><x14:conditionalFormattings>${this.bars
          .map(
            (b) =>
              `<x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:cfRule type="dataBar" id="${b.id}"><x14:dataBar minLength="0" maxLength="100" showValue="0" gradient="0"><x14:cfvo type="num"><xm:f>0</xm:f></x14:cfvo><x14:cfvo type="num"><xm:f>1</xm:f></x14:cfvo><x14:negativeFillColor rgb="${argb(
                b.color,
              )}"/><x14:axisColor rgb="${argb(b.color)}"/></x14:dataBar></x14:cfRule><xm:sqref>${b.ref}</xm:sqref></x14:conditionalFormatting>`,
          )
          .join("")}</x14:conditionalFormattings></ext></extLst>`,
      );
    this.write("</worksheet>");
    this.flush(true);
  }
  /** The cells that go on paper. */
  get area() {
    return `$A$1:$${letters(Math.max(this.wide, this.look.widths.length))}$${Math.max(1, this.row)}`;
  }
}

/** Text in the look of the workbook, for the axes and the legend of a chart. */
const words = (size: number, color: string) =>
  `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size * 100}" b="0"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:latin typeface="${FONT}"/></a:defRPr></a:pPr><a:endParaRPr lang="en-GB"/></a:p></c:txPr>`;
const paint = (color: string) =>
  `<a:solidFill><a:srgbClr val="${color.replace("#", "").toUpperCase()}"/></a:solidFill>`;

function chartText(c: Chart) {
  const numbers = (from: string, are: number[], format: string) =>
      `<c:numRef><c:f>${xml(from)}</c:f><c:numCache><c:formatCode>${xml(format)}</c:formatCode><c:ptCount val="${are.length}"/>${are
        .map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`)
        .join("")}</c:numCache></c:numRef>`,
    labels = c.labels.format
      ? numbers(c.labels.from, c.labels.are as number[], c.labels.format)
      : `<c:strRef><c:f>${xml(c.labels.from)}</c:f><c:strCache><c:ptCount val="${c.labels.are.length}"/>${c.labels.are
          .map((v, i) => `<c:pt idx="${i}"><c:v>${xml(String(v))}</c:v></c:pt>`)
          .join("")}</c:strCache></c:strRef>`,
    one = (s: Chart["series"][number], i: number) => {
      const how =
        s.as === "column"
          ? `<c:spPr>${paint(s.color)}<a:ln><a:noFill/></a:ln></c:spPr><c:invertIfNegative val="0"/>`
          : s.as === "area"
            ? `<c:spPr>${paint(s.color)}<a:ln><a:noFill/></a:ln></c:spPr>`
            : `<c:spPr><a:ln w="19050" cap="flat">${paint(s.color)}${s.dashed ? '<a:prstDash val="dash"/>' : ""}<a:round/></a:ln></c:spPr><c:marker><c:symbol val="none"/></c:marker>`;
      return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:v>${xml(s.name)}</c:v></c:tx>${how}<c:cat>${labels}</c:cat><c:val>${numbers(
        s.from,
        s.are,
        "General",
      )}</c:val>${s.as === "line" ? '<c:smooth val="0"/>' : ""}</c:ser>`;
    },
    axes = '<c:axId val="111111111"/><c:axId val="222222222"/>',
    group = (as: "column" | "area" | "line") => {
      const some = c.series.map((s, i) => [s, i] as const).filter(([s]) => s.as === as);
      if (!some.length) return "";
      const body = some.map(([s, i]) => one(s, i)).join("");
      return as === "column"
        ? `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>${body}<c:gapWidth val="55"/><c:overlap val="-8"/>${axes}</c:barChart>`
        : as === "area"
          ? `<c:areaChart><c:grouping val="standard"/><c:varyColors val="0"/>${body}${axes}</c:areaChart>`
          : `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${body}<c:marker val="1"/>${axes}</c:lineChart>`;
    },
    skip = Math.ceil(c.labels.are.length / 12);
  return `${HEAD}<c:chartSpace xmlns:c="${NS}/drawingml/2006/chart" xmlns:a="${NS}/drawingml/2006/main" xmlns:r="${REL}"><c:roundedCorners val="0"/><c:chart><c:autoTitleDeleted val="1"/><c:plotArea><c:layout/>${group(
    "area",
  )}${group("column")}${group(
    "line",
  )}<c:catAx><c:axId val="111111111"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="${xml(
    c.labels.format ?? "General",
  )}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr><a:ln w="9525">${paint(
    "#afc3cd",
  )}</a:ln></c:spPr>${words(9, "435D6A")}<c:crossAx val="222222222"/><c:crosses val="autoZero"/><c:auto val="0"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:tickLblSkip val="${skip}"/><c:noMultiLvlLbl val="1"/></c:catAx><c:valAx><c:axId val="222222222"/><c:scaling><c:orientation val="minMax"/><c:max val="${
    c.top
  }"/><c:min val="${c.low}"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines><c:spPr><a:ln w="6350">${paint(
    "#d2dfe5",
  )}</a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="${xml(c.format)}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${words(
    9,
    "435D6A",
  )}<c:crossAx val="111111111"/><c:crosses val="autoZero"/><c:crossBetween val="${
    c.series.some((s) => s.as === "column") ? "between" : "midCat"
  }"/><c:majorUnit val="${c.step}"/></c:valAx><c:spPr><a:noFill/></c:spPr></c:plotArea><c:legend><c:legendPos val="t"/><c:overlay val="0"/>${words(
    9,
    "0B2632",
  )}</c:legend><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr>${paint("#ffffff")}<a:ln><a:noFill/></a:ln></c:spPr></c:chartSpace>`;
}

/** Everything that hangs over the cells of one sheet: charts and pictures. */
function drawingText(s: Sheet) {
  const xdr = `${NS}/drawingml/2006/spreadsheetDrawing`,
    corner = (name: "from" | "to", [row, column]: [number, number]) =>
      `<xdr:${name}><xdr:col>${column - 1}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row - 1}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:${name}>`,
    // A picture is measured in units of which there are 9,525 in a pixel.
    px = (n: number) => Math.round(n * 9525);
  return `${HEAD}<xdr:wsDr xmlns:xdr="${xdr}" xmlns:a="${NS}/drawingml/2006/main" xmlns:r="${REL}">${s.charts
    .map(
      (c, i) =>
        `<xdr:twoCellAnchor>${corner("from", c.place.from)}${corner("to", c.place.to)}<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${
          i + 2
        }" name="Chart ${i + 1}" descr="${xml(c.about)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${NS}/drawingml/2006/chart"><c:chart xmlns:c="${NS}/drawingml/2006/chart" r:id="rId${
          i + 1
        }"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`,
    )
    .join("")}${s.pictures
    .map(
      (p, i) =>
        `<xdr:oneCellAnchor><xdr:from><xdr:col>${p.column - 1}</xdr:col><xdr:colOff>${px(p.x)}</xdr:colOff><xdr:row>${p.row - 1}</xdr:row><xdr:rowOff>${px(
          p.y,
        )}</xdr:rowOff></xdr:from><xdr:ext cx="${px(p.width)}" cy="${px(p.height)}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${
          s.charts.length + i + 2
        }" name="Picture ${i + 1}" descr="${xml(p.about)}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${
          s.charts.length + i + 1
        }"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${px(p.width)}" cy="${px(
          p.height,
        )}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`,
    )
    .join("")}</xdr:wsDr>`;
}

export class Workbook {
  readonly styles = new Styles();
  readonly sheets: Sheet[] = [];
  private readonly strings = new Map<string, number>();
  private used = 0;
  private ids = 0;
  private readonly zip = new Zipped();
  /** The same picture on every sheet is kept once. */ private readonly media: Uint8Array[] = [];
  constructor(
    readonly about: { title: string; subject: string; by: string; at: Date },
    /** How the rows of a table look. */ private readonly tableLook: { stripe: string },
  ) {}
  /** The number of a piece of text. Each is kept once, however many cells have it. */
  word(s: string) {
    this.used++;
    const had = this.strings.get(s);
    if (had !== undefined) return had;
    this.strings.set(s, this.strings.size);
    return this.strings.size - 1;
  }
  nextId() {
    return `{5B0C6B8A-0D7E-4C53-9E55-${String(++this.ids).padStart(12, "0")}}`;
  }
  private put(path: string, what: string | Uint8Array) {
    this.zip.add(path)(what, true);
  }
  /** Starts a sheet. The one before it has to be finished, because the file is written from start to end. */
  sheet(name: string, look: Sheet["look"], fill: (s: Sheet) => void) {
    const n = this.sheets.length + 1,
      s = new Sheet(this, name, look, this.zip.add(`xl/worksheets/sheet${n}.xml`));
    this.sheets.push(s);
    fill(s);
    s.close({ drawing: s.charts.length + s.pictures.length > 0, table: !!s.table });
    return s;
  }
  finish(): Uint8Array {
    const relations = (list: [type: string, target: string, id?: string][]) =>
        `${HEAD}<Relationships xmlns="${NS}/package/2006/relationships">${list
          .map(
            ([type, target, id], i) => `<Relationship Id="${id ?? `rId${i + 1}`}" Type="${type}" Target="${target}"/>`,
          )
          .join("")}</Relationships>`,
      kinds: string[] = [],
      kind = (path: string, type: string) => kinds.push(`<Override PartName="/${path}" ContentType="${type}"/>`),
      office = "application/vnd.openxmlformats-officedocument";
    let [charts, drawings, tables] = [0, 0, 0];
    for (const [i, s] of this.sheets.entries()) {
      kind(`xl/worksheets/sheet${i + 1}.xml`, `${office}.spreadsheetml.worksheet+xml`);
      const own: [string, string, string][] = [];
      if (s.charts.length + s.pictures.length) {
        const n = ++drawings,
          list: [string, string][] = [];
        for (const c of s.charts) {
          this.put(`xl/charts/chart${++charts}.xml`, chartText(c));
          kind(`xl/charts/chart${charts}.xml`, `${office}.drawingml.chart+xml`);
          list.push([`${REL}/chart`, `../charts/chart${charts}.xml`]);
        }
        for (const { png } of s.pictures) {
          if (!this.media.includes(png)) this.put(`xl/media/image${this.media.push(png)}.png`, png);
          list.push([`${REL}/image`, `../media/image${this.media.indexOf(png) + 1}.png`]);
        }
        this.put(`xl/drawings/drawing${n}.xml`, drawingText(s));
        kind(`xl/drawings/drawing${n}.xml`, `${office}.drawing+xml`);
        this.put(`xl/drawings/_rels/drawing${n}.xml.rels`, relations(list));
        own.push([`${REL}/drawing`, `../drawings/drawing${n}.xml`, "rId1"]);
      }
      if (s.table) {
        const t = s.table,
          n = ++tables;
        this.put(
          `xl/tables/table${n}.xml`,
          `${HEAD}<table xmlns="${MAIN}" id="${n}" name="${xml(t.name)}" displayName="${xml(t.name)}" ref="${t.ref}" totalsRowShown="0"><autoFilter ref="${
            t.ref
          }"/><tableColumns count="${t.columns.length}">${t.columns
            .map((c, at) => `<tableColumn id="${at + 1}" name="${said(c)}"/>`)
            .join(
              "",
            )}</tableColumns><tableStyleInfo name="Striped" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/></table>`,
        );
        kind(`xl/tables/table${n}.xml`, `${office}.spreadsheetml.table+xml`);
        own.push([`${REL}/table`, `../tables/table${n}.xml`, "rId2"]);
      }
      if (own.length) this.put(`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, relations(own));
    }
    const stripe = this.styles.change({ fill: this.tableLook.stripe }),
      name = (s: Sheet) => `'${s.name.replaceAll("'", "''")}'`,
      repeats = this.sheets.flatMap((s, i) =>
        s.repeat
          ? [
              `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${xml(name(s))}!$${s.repeat[0]}:$${s.repeat[1]}</definedName>`,
            ]
          : [],
      ),
      areas = this.sheets.map(
        (s, i) => `<definedName name="_xlnm.Print_Area" localSheetId="${i}">${xml(name(s))}!${s.area}</definedName>`,
      ),
      when = this.about.at.toISOString().replace(/\.\d+Z$/, "Z");
    this.put(
      "xl/styles.xml",
      this.styles.text(
        `<tableStyles count="1" defaultTableStyle="Striped" defaultPivotStyle="PivotStyleLight16"><tableStyle name="Striped" pivot="0" count="1"><tableStyleElement type="secondRowStripe" dxfId="${stripe}"/></tableStyle></tableStyles>`,
      ),
    );
    kind("xl/styles.xml", `${office}.spreadsheetml.styles+xml`);
    this.put(
      "xl/workbook.xml",
      `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><workbookPr defaultThemeVersion="124226"/><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000" activeTab="0"/></bookViews><sheets>${this.sheets
        .map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join(
          "",
        )}</sheets><definedNames>${[...areas, ...repeats].join("")}</definedNames><calcPr calcId="191029"/></workbook>`,
    );
    kind("xl/workbook.xml", `${office}.spreadsheetml.sheet.main+xml`);
    const n = this.sheets.length;
    this.put(
      "xl/_rels/workbook.xml.rels",
      relations([
        ...this.sheets.map((_, i): [string, string] => [`${REL}/worksheet`, `worksheets/sheet${i + 1}.xml`]),
        [`${REL}/styles`, "styles.xml", `rId${n + 1}`],
        [`${REL}/sharedStrings`, "sharedStrings.xml", `rId${n + 2}`],
      ]),
    );
    // The text of all cells, a part at a time.
    const words = this.zip.add("xl/sharedStrings.xml");
    let some = [`${HEAD}<sst xmlns="${MAIN}" count="${this.used}" uniqueCount="${this.strings.size}">`];
    for (const s of this.strings.keys()) {
      some.push(`<si><t xml:space="preserve">${said(s)}</t></si>`);
      if (some.length >= 1000) {
        words(some.join(""));
        some = [];
      }
    }
    words(`${some.join("")}</sst>`, true);
    kind("xl/sharedStrings.xml", `${office}.spreadsheetml.sharedStrings+xml`);
    this.put(
      "docProps/core.xml",
      `${HEAD}<cp:coreProperties xmlns:cp="${NS}/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(
        this.about.title,
      )}</dc:title><dc:subject>${xml(this.about.subject)}</dc:subject><dc:creator>${xml(
        this.about.by,
      )}</dc:creator><cp:lastModifiedBy>${xml(this.about.by)}</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">${when}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${when}</dcterms:modified></cp:coreProperties>`,
    );
    kind("docProps/core.xml", "application/vnd.openxmlformats-package.core-properties+xml");
    this.put(
      "_rels/.rels",
      relations([
        [`${REL}/officeDocument`, "xl/workbook.xml"],
        [`${NS}/package/2006/relationships/metadata/core-properties`, "docProps/core.xml"],
      ]),
    );
    this.put(
      "[Content_Types].xml",
      `${HEAD}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${kinds.join("")}</Types>`,
    );
    return this.zip.finish(this.about.at);
  }
}
