/**
 * One line of a CSV file. Text that a spreadsheet would run as a formula gets a quote mark in front, because the
 * words come from emails and anyone can write an email.
 */
export const csvLine = (cells: (string | number | null)[]) =>
  cells
    .map((c) => {
      if (typeof c === "number") return String(c);
      const text = /^[=+\-@\t\r]/.test(c ?? "") ? `'${c}` : (c ?? "");
      return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
    })
    .join(",") + "\r\n";
