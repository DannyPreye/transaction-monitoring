# How to test it

**Address:** https://transaction-monitoring.olawoyindaniel15.workers.dev

The submission form has the password. It is the same for both logins.

| Login                       | Sees                                                                          |
| --------------------------- | ----------------------------------------------------------------------------- |
| `lead@bas-finance.example`  | A monitoring lead: every company, importing, and every setting                |
| `alpha@bas-finance.example` | An analyst who may see Alpha Commodities only, and cannot import or change it |

The first portfolio already holds the 200 supplied emails. **To load anything yourself, make a portfolio of your own:**
open the name of the portfolio at the top of the menu and choose **New portfolio**. It starts empty, nothing you do in it
touches the first one, and you can delete it under **Settings**, **Portfolio**.

## The workflow in the brief, step by step

1. **Import.** In a new portfolio, open **Import notifications** and drop in the ZIP from the brief, or
   `transaction_alerts.mbox`, or `transaction_alerts_raw.csv`. The app knows none of these accounts, so it lists them
   and asks which company each one belongs to. The ZIP has the README in it, which fills in the companies, opening
   balances and thresholds. Without the README, type them. Two accounts are not in the README (••9999 and ••7777), so
   they are left unticked.
2. **Review what was processed.** **Import history** says what became of every email: 182 transactions recorded, 6
   duplicate notifications, 5 exact copies, 4 that need review, 1 failed payment and 2 not about a payment. Import a
   file again, or the other format: nothing new, and no figure moves. **Transactions** has every one with its category,
   and filters by company, account, type and dates.
3. **Company profiles.** Open a company in the menu. The estimated balance stands beside the bank-reported one. Choose a
   day in the chart, or drag across several, to see its transactions.
4. **The portfolio.** The **Dashboard** has the same for all companies together.
5. **Investigate an alert.** In **Risk alerts**, open "TXNFAILED did not go through". It says what triggered it and shows
   the balance at that moment. **Ask AI what led to it** asks for an explanation.
6. **AI insights.** In **AI insights**, choose a company. Every reference opens its transaction. The line under the text
   says how much was checked, and what was taken out. Then press **Ask AI**, at the bottom right of every page, and ask
   something like "How much did Alpha spend on fuel?", followed by "And who got the most of it?"
   For the long form, open **Reports**, choose a company or the whole portfolio, and press **Write the report with AI** if
   it is not there yet (about a minute). **Download PDF** saves it.
7. **Record what you did.** On an alert, choose **Under review**, write an observation or an action, then **Resolved**,
   which asks what settled it. **Record as an action** does the same for a recommendation from AI.
8. **Import more.** Load your own emails, or paste one (there is an example below). Balances, alerts and charts follow
   at once. A report that AI wrote before says that it is out of date.

To take the figures away, filter **Transactions** as you like and press **Export to Excel**. The totals are formulas over
the list, so they can be checked there, and each reference opens its transaction in the app.

## Figures to expect from the 200 emails

|                                      |                     Alpha Commodities |                        Horizon Trading |
| ------------------------------------ | ------------------------------------: | -------------------------------------: |
| Transactions                         |                    91 (39 in, 52 out) |                     91 (41 in, 50 out) |
| Total inflows                        |                           ₦74,300,000 |                           ₦164,300,000 |
| Total outflows                       |                           ₦79,645,000 |                           ₦164,420,000 |
| Net cash flow                        |                           −₦5,345,000 |                              −₦120,000 |
| Estimated balance                    |                            ₦2,655,000 |                            ₦14,880,000 |
| Lowest point                         | ₦395,000, after TXN026 on 26 December | ₦9,280,000, after HB021 on 26 December |
| Bank-reported balances that match it |                              48 of 48 |                               89 of 89 |
| Risk alerts                          |                                    34 |                                      9 |

Together: ₦17,535,000 estimated balance, ₦238,600,000 in, ₦244,065,000 out, 182 transactions and 43 risk alerts.

## Another company, or other banks

**Dashboard**, **Add a company** asks for its name, its bank account and its thresholds. If it has more accounts, at the
same bank or at others, press **Add another bank account** in the same form, or later under **Account balances** on its
page. The company's balance, alerts and AI cover all of them together, and each account is shown with its own balance.

Its page then opens with a box for the bank's files. The app also accepts:

- **Emails from any bank** as `.mbox`, `.eml`, a ZIP of them, or a `.csv` with From and Body columns. The words banks
  use for account, amount, type, date, narration, reference and balance are recognised in many layouts, and in sentences.
- **A bank statement as a `.csv`:** a date, a description, and either one amount with a type or a sign, or one column for
  money in and one for money out. A balance column is used as the bank-reported balance.
- **One notification, pasted.** For example, for Alpha Commodities, with **Bank A** chosen:

```text
Account: ******1234
Transaction Type: DEBIT
Amount: NGN 1,000,000.00
Transaction Date: 02-Jan-2027 10:00 WAT
Narration: Transfer to Fuel supplier
Reference: TXN500
```

After the 200 emails, that brings Alpha to ₦1,655,000 and raises a low liquidity alert.

## A mailbox

**Import notifications**, **Connect a mailbox** reads the bank's emails straight from a mailbox, and new ones as they
arrive. Everyone who tests shares the lead login and would see what it brings in, so use a mailbox made for testing.

1. Make an app password for it. For Gmail that needs 2-Step Verification, and the page has a link to the right place.
2. Give the address and that password, and press **Look inside**. You see who writes there. No email has been opened yet.
3. Tick the senders that may be read, and connect. The emails go through the same steps as a file.
4. Send it another bank notification, and press **Check now**. (The app does the same by itself every half hour.)
5. **Disconnect** deletes the password. The transactions stay.

The supplied emails can be tried this way too: import `transaction_alerts.mbox` into a mailbox with a mail program such
as Thunderbird. Loading the same file afterwards brings nothing new.

## Things worth trying to break

| Try                                                             | What should happen                                                             |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| A payment dated in the middle of December                       | It goes where it belongs in time, and later balances and alerts follow         |
| The same reference with another amount                          | It waits for a person. The first one still counts                              |
| The same payment again, forwarded or as HTML                    | Counted once                                                                   |
| No amount, no reference, 31 February, an amount in dollars      | It waits, with the reason                                                      |
| An account nobody has added, or a sender that is not the bank   | It waits, and the app offers to add the account                                |
| A wrong password for a mailbox, or a server that is not there   | A clear message, and nothing is saved                                          |
| A payment that failed or was declined                           | Raises an alert and moves no balance                                           |
| A payment that is pending or was reversed                       | It waits, and the app asks whether the money moved                             |
| A file cut in half, a picture, an Excel file                    | A clear message, and nothing is saved                                          |
| A wrong opening balance                                         | Correct it with **Edit** on the company's page. Everything is worked out again |
| Leaving a decision on an unclear email, then changing your mind | **Undo this decision** puts it back                                            |

## Signing in and who sees what

- **Add a person** under **Settings**, **People**. The app shows a password once. They must choose their own at the first
  sign-in, and see only the companies you ticked.
- **Try to reach the other company.** As **lead**, open Horizon Trading and copy the address. Sign out, sign in as
  **alpha** and paste it: the page cannot be found, the same as a made-up address. Search, alerts, the exports, the
  PDF and AI show nothing of Horizon either.
- **Wrong passwords** are stopped after five tries in 15 minutes, for that person at that address.
- The two logins above are shared by everyone who tests, so their password cannot be changed and no company can be
  removed from the first portfolio with them. In a portfolio of your own you can remove anything.
