"""
A second opinion on the figures, from a program that shares nothing with the app: another language, another way of
reading the emails (searches over the whole text), and balances added up by a database. Needs only Python 3.

    python scripts/second_opinion.py dataset/transaction_alerts.mbox
"""

import html
import mailbox
import re
import sqlite3
import sys
from collections import Counter
from datetime import datetime

# Last four digits: name, opening balance, minimum and large payment in naira, from the README that came with the emails.
COMPANIES = {
    "1234": ("Alpha Commodities", 8_000_000, 2_000_000, 5_000_000),
    "5678": ("Horizon Trading", 15_000_000, 5_000_000, 10_000_000),
}
MONEY = r"\s*(?:NGN\s*|₦)([\d,]+\.\d\d)"


def kobo(said):
    return int(re.sub(r"\D", "", said))


def naira(amount):
    return f"{amount / 100:,.2f}"


def when(text):
    said = re.search(r"(?:Transaction Date|Value Date):\s*(.+?) WAT", text).group(1)
    return datetime.strptime(said, "%d-%b-%Y %H:%M" if "-" in said else "%d/%m/%Y %I:%M %p").isoformat()


def main(path):
    db, results = sqlite3.connect(":memory:"), Counter()
    db.execute("create table t (account, reference, number, change, at, printed, unique (account, reference))")
    for message in mailbox.mbox(path, create=False):
        text = html.unescape(re.sub(r"<[^>]+>", "", message.get_payload(decode=True).decode("utf-8")))
        account = re.search(r"(?:Account|A/c No):\s*[*X]+(\d{4})", text)
        amount = re.search(r"(?:Amount|Withdrawal posted|Deposit received):" + MONEY, text)
        printed = re.search(r"(?:Available Balance|Bal):" + MONEY, text)
        if not account:
            results["not about a payment"] += 1
        elif re.search(r"Status:\s*FAILED", text):
            results["refused by the bank"] += 1
        elif not amount:
            results["without an amount"] += 1
        elif account.group(1) not in COMPANIES:
            results["for an unknown account"] += 1
        else:
            reference = re.search(r"(?:Reference|Txn ID):\s*(\S+)", text).group(1)
            sign = 1 if re.search(r"Type: CREDIT|Deposit received", text) else -1
            row = (
                account.group(1),
                reference,
                int(re.sub(r"\D", "", reference)),
                sign * kobo(amount.group(1)),
                when(text),
                printed and kobo(printed.group(1)),
            )
            old = db.execute("select * from t where account = ? and reference = ?", row[:2]).fetchone()
            if old:
                results["copies" if old == row else "that contradict another"] += 1
            else:
                db.execute("insert into t values (?, ?, ?, ?, ?, ?)", row)
                results["transactions"] += 1
    print(f"{sum(results.values())} emails:", ", ".join(f"{n} {what}" for what, n in results.most_common()))

    for account, (name, *limits) in COMPANIES.items():
        opening, floor, large = (100 * n for n in limits)
        rows = db.execute(
            "select reference, change, printed, ? + sum(change) over (order by at, number) as balance"
            " from t where account = ? order by at, number",
            (opening, account),
        ).fetchall()
        balances = [opening] + [row[3] for row in rows]
        came_in, went_out = sum(r[1] for r in rows if r[1] > 0), -sum(r[1] for r in rows if r[1] < 0)
        given = [row for row in rows if row[2] is not None]
        dips = sum(now < floor <= before for before, now in zip(balances, balances[1:]))
        print(f"\n{name}: {len(rows)} transactions")
        print(f"  in {naira(came_in)}, out {naira(went_out)}, net {naira(came_in - went_out)}")
        print(f"  closing balance {naira(balances[-1])}, lowest {naira(min(balances))}")
        print(f"  balances printed by the bank that match: {sum(r[2] == r[3] for r in given)} of {len(given)}")
        print(f"  times it fell below {naira(floor)}: {dips}")
        print(f"  payments over {naira(large)}: {', '.join(r[0] for r in rows if -r[1] > large)}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main(sys.argv[1] if len(sys.argv) > 1 else "dataset/transaction_alerts.mbox")
