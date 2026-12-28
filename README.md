# Waterline

Waterline reads the transaction alerts that banks send, turns them into checked transactions, and watches the cash of
the companies a lender has financed. It was built for Ark Capital's Stage Two technical assessment.

**Live:** https://transaction-monitoring.olawoyindaniel15.workers.dev (the demo logins are in the submission form)

- [How to test it](docs/how-to-test.md): the eight steps of the brief's workflow, the figures to expect, and ways to
  try to break it
- [Technical document](docs/technical-document.md): architecture, methods, AI safeguards, assumptions, limitations
- [The brief, line by line](docs/requirements.md): where each requirement is in the app, and what checks it

## What it does

- **Reads the bank's emails from a mailbox** as they arrive, once a lead has connected it. It opens only the senders they
  chose, and changes nothing in the mailbox.
- **Loads files as well:** alert emails (`.mbox`, `.eml`, a ZIP, or a `.csv` of them), a bank statement as a `.csv`, or one
  notification pasted in.
- **Works for any company and bank.** No company, bank, account or threshold is written in the code. Load a file about
  accounts it has never seen, and it lists them and asks whose they are.
- **Keeps every balance explainable.** Each transaction leads to the message it came from, and the estimated balance
  stands beside the one the bank reported.
- **Raises risk alerts** that say what triggered them, and keeps what people find, do and decide about them.
- **Uses AI to explain, never to count.** It writes insights and answers questions, and the app checks each figure and
  reference before anyone sees it.
- **Writes the monitoring report.** AI puts the finished figures of a company, or of the whole portfolio, into a report
  with tables, charts, risks, recommendations and the transactions it cites. It is there to read, or to save as a PDF.
- **Exports to Excel.** The transactions on the screen become a designed workbook: a summary with charts, the full list
  with filters, totals by day, category and counterparty as live formulas, and a link back to each transaction.
- **Keeps companies and portfolios apart.** People are added and limited to companies in the app itself.

## What it makes of the 200 supplied emails

|                                      | Alpha Commodities | Horizon Trading |
| ------------------------------------ | ----------------: | --------------: |
| Transactions                         |                91 |              91 |
| Total inflows                        |       ₦74,300,000 |    ₦164,300,000 |
| Total outflows                       |       ₦79,645,000 |    ₦164,420,000 |
| **Estimated balance**                |    **₦2,655,000** | **₦14,880,000** |
| Bank-reported balances that match it |          48 of 48 |        89 of 89 |
| Risk alerts                          |                34 |               9 |

The other 18 emails are 11 copies, 4 held for a person because something is missing or unknown, 1 payment that failed,
and 2 that are not about a payment. None of them moves a balance.

You can check these figures without trusting the app: `python scripts/second_opinion.py` works them out again in another
language, with none of the app's code.

## Run it on your own computer

You need Node 22 or newer and pnpm. Without a `DATABASE_URL` it uses a small Postgres inside the project folder.

```bash
pnpm install
cp .env.example .env.local   # then fill in BETTER_AUTH_SECRET and SETUP_PASSWORD
pnpm run setup
pnpm dev                     # http://localhost:3300
```

`pnpm run setup` makes the tables. On an empty database it also reads two things that are not part of the code:

- `setup/organisation.json`: the name of the organisation and who can sign in at first. Everyone starts with the
  password in `SETUP_PASSWORD`. More people are added in the app.
- `dataset/`: files to start with. Put `transaction_alerts.mbox` or `transaction_alerts_raw.csv` there, and the
  `README.txt` that came with them, which lists the companies, their opening balances and thresholds. Without files the
  app starts empty, and you load them in the app.

The AI parts need an `OPENROUTER_API_KEY`. Without one everything else works, and insights and reports come from fixed
rules.

## Put it on Cloudflare

You need a Postgres database, and a Cloudflare account on the paid Workers plan.

1. Make a connection to the database and a small store: `wrangler hyperdrive create` and `wrangler kv namespace create`.
   Put their two ids, your account id and your address in `wrangler.jsonc`, empty `SHARED_LOGINS`, and set `placement`
   to where your database is. The store holds one note, so that the clock wakes the database only when a mailbox is
   connected.
2. Write a file like `.env.local` with the values for the live app, and keep it out of the repository.
   `pnpm run setup <that file>` makes the tables and the first logins.
3. Give the app its two secrets: `wrangler secret put BETTER_AUTH_SECRET`, and the same for `OPENROUTER_API_KEY`.
4. In a clean clone, run `bash scripts/deploy.sh <that file>`. It builds the app, stops if any of those private values is
   in the build, and puts it live with its half-hourly clock.

Run step 2 again before step 4 whenever the tables have changed. It leaves everything that people recorded alone.

## Checks

```bash
pnpm typecheck
pnpm lint
pnpm test                      # reading, sums, rules, access and AI checks, on a Postgres that runs in memory
pnpm build && pnpm test:e2e    # the whole workflow in a browser, on a computer, a tablet and a phone
```

The tests that use the supplied emails read them from `dataset/`. It is not in this repository, because the files are
Ark Capital's. Without them those tests are skipped, and the others use companies made up for the tests.

`pnpm exec tsx --conditions=react-server scripts/try-ai.ts` asks the real AI questions whose answers are known, and says
which it got right. It costs a few cents. `node scripts/check-live.mjs` signs in to the live site, goes through the
workflow in a new portfolio, compares every total, and deletes that portfolio again.

## Where things are

| Folder                      | What it holds                                                                          |
| --------------------------- | -------------------------------------------------------------------------------------- |
| `src/lib/banks`             | The words banks use, and the code that reads an alert from any bank                    |
| `src/lib`                   | Logic with no database: files, money, balances, rules, categories, AI checks           |
| `src/lib/paper`             | Draws a report as a PDF                                                                |
| `src/lib/excel`             | Writes the transactions as an Excel workbook                                           |
| `src/server`                | Everything that touches the database: access, importing, mailboxes, alerts, people, AI |
| `src/app`, `src/components` | Pages and their parts                                                                  |
| `src/db`, `drizzle`         | Tables, and the steps that create them                                                 |
| `worker.ts`                 | What Cloudflare runs: the site, and the clock that has mailboxes read every half hour  |
| `setup`                     | Who uses this installation. Read once, by `pnpm run setup`                             |
| `tests`, `e2e`              | Unit tests and browser tests. Everything made up for them is in `tests/made-up`        |

## Common changes

| To do this                                    | Do this                                                  |
| --------------------------------------------- | -------------------------------------------------------- |
| Add a company, a bank, an account or a person | In the app. No code is involved                          |
| Change when an alert is raised                | In the app, under **Settings**, for each company         |
| Teach it a new word that banks use            | Add it to the list in `src/lib/banks/labels.ts`          |
| Add a kind of alert                           | Write a rule in `src/lib/rules.ts` and add it to `RULES` |
| Add or change a category                      | Edit the list in `src/lib/category.ts`                   |
| Change how often mailboxes are read           | `crons` in `wrangler.jsonc`                              |
| Change the AI models or what they may cost    | The `AI_` settings in `.env.example`                     |
