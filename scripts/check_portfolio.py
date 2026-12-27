"""
Adds up any mailbox of bank alerts without using anything from the app: another language, and its own way of reading
the emails. It prints what each account should come to, to compare with what the app shows.

    python scripts/check_portfolio.py made-up-portfolio.zip
"""

import html
import mailbox
import re
import sys
import tempfile
import zipfile
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

MONEY = r"(?:NGN|₦)\s*([\d,]+\.\d\d)"
MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()


def when(text):
    """The first date and clock time in the message, in any of the layouts used here."""
    day = re.search(r"(\d{1,2})[ /-]([A-Za-z]{3,9}|\d{2})[ /-](\d{4})", text)
    clock = re.search(r"(\d{1,2}):(\d{2})(?:\s*(AM|PM))?", text[day.end():])
    month = day[2] if day[2].isdigit() else 1 + MONTHS.index(day[2][:3])
    hour = int(clock[1]) % 12 + (12 if clock[3] == "PM" else 0) if clock[3] else int(clock[1])
    return datetime(int(day[3]), int(month), int(day[1]), hour, int(clock[2]))


def main(path):
    sys.stdout.reconfigure(encoding="utf-8")
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        readme = z.read(next(n for n in names if n.lower().startswith("readme"))).decode()
        raw = z.read(next(n for n in names if n.endswith(".mbox")))
    registry = {
        m[3]: (m[1], int(m[4].replace(",", "")) * 100)
        for m in re.finditer(r"^(\S.*?)\s{2,}(\S.*?)\s{2,}(\d{4})\s{2,}([\d,]+)\s", readme, re.M)
    }
    with tempfile.TemporaryDirectory() as folder:
        file = Path(folder) / "in.mbox"
        file.write_bytes(raw)
        box = mailbox.mbox(str(file), create=False)
        texts = [m.get_payload(decode=True).decode("utf-8") for m in box]
        box.close()
    seen, results, books = set(), Counter(), defaultdict(list)
    for body in texts:
        text = html.unescape(re.sub(r"<[^>]+>", " ", body))
        # The first four digits that follow a mask, such as 00****2468 or XXXXXX8642.
        account = re.search(r"[*X]+(\d{4})\b", text)
        amounts = re.findall(MONEY, text)
        reference = re.search(r"\bRef(?:erence)?(?: No)?[:\s]+([A-Z]+-?\d+)", text)
        if not account or not reference:
            results["not about a payment"] += 1
        elif "FAILED" in text:
            results["failed"] += 1
        elif not amounts:
            results["without an amount"] += 1
        elif account[1] not in registry:
            results["for an account that is not in the list"] += 1
        elif (account[1], reference[1]) in seen:
            results["repeats"] += 1
        else:
            seen.add((account[1], reference[1]))
            results["transactions"] += 1
            credit = bool(re.search(r"\b(?:credited|Credit|CR)\b", text))
            kobo = [int(a.replace(",", "").replace(".", "")) for a in amounts]
            books[account[1]].append((when(text), reference[1], credit, kobo[0], kobo[1] if len(kobo) > 1 else None))
    print(f"{len(texts)} emails: " + ", ".join(f"{n} {what}" for what, n in results.most_common()))
    for last4, (company, opening) in registry.items():
        balance, given, agree = opening, 0, 0
        low = opening
        for _, _, credit, amount, printed in sorted(books[last4], key=lambda t: (t[0], t[1])):
            balance += amount if credit else -amount
            low = min(low, balance)
            if printed is not None:
                given += 1
                agree += printed == balance
        money_in = sum(t[3] for t in books[last4] if t[2])
        money_out = sum(t[3] for t in books[last4] if not t[2])
        print(
            f"{company}: {len(books[last4])} transactions, inflows {money_in / 100:,.2f}, "
            f"outflows {money_out / 100:,.2f}, balance {balance / 100:,.2f}, lowest {low / 100:,.2f}, "
            f"{agree} of {given} bank balances agree"
        )


main(sys.argv[1])
