# Waterline

Waterline reads bank alert emails, turns them into checked transactions, and watches the cash of the companies a
lender has financed. It was built for Ark Capital's Stage Two technical assessment.

**Live:** https://transaction-monitoring.olawoyindaniel15.workers.dev (the demo logins are in the submission form)

- [How to test it](docs/how-to-test.md): a ten-minute tour, the figures to expect, and ways to try to break it
- [Technical document](docs/technical-document.md): architecture, methods, AI safeguards, assumptions, limitations

## What it makes of the 200 emails

|                                         | Alpha Commodities | Horizon Trading |
| --------------------------------------- | ----------------: | --------------: |
| Transactions                            |                91 |              91 |
| Money in                                |       ₦74,300,000 |    ₦164,300,000 |
| Money out                               |       ₦79,645,000 |    ₦164,420,000 |
| **Closing balance, our estimate**       |    **₦2,655,000** | **₦14,880,000** |
| Balances printed by the bank that match |          48 of 48 |        89 of 89 |
| Alerts                                  |                33 |               8 |

The other 18 emails are 11 copies, 4 held for a person because something is missing or unknown, 1 payment the bank
refused, and 2 notices about no payment. None of them moves a balance.

You can check these figures without trusting the app: `python scripts/second_opinion.py` works them out again in another
language, with none of the app's code.

## How it works, in short

1. **Fixed code reads the emails.** One small file per bank says how its alerts are worded. AI never touches the
   numbers.
2. **Doubt is never guessed away.** An email with something missing, unknown or contradictory waits for a person, with
   the reason.
3. **Balances are worked out, never stored.** A late email corrects every balance and alert after it.
4. **Ten fixed rules raise the alerts.** Each has limits per company and shows the transactions behind it.
5. **AI explains, and the app checks it.** Every figure and reference the AI writes is looked up in the records. What
   does not match is taken out, and the page says so.
6. **One rule decides who sees what,** and every query goes through it.

## Run it on your own computer

You need Node 22 or newer and pnpm. Without a `DATABASE_URL` it uses a small Postgres inside the project folder.

```bash
pnpm install
cp .env.example .env.local   # then fill in BETTER_AUTH_SECRET and DEMO_PASSWORD
pnpm run setup               # makes the tables, the two companies and the three demo logins
pnpm dev                     # http://localhost:3300
```

Then sign in and import `transaction_alerts.mbox` or `transaction_alerts_raw.csv`. The AI parts need an
`OPENROUTER_API_KEY`. Without one, everything else works, and summaries come from fixed rules instead.

## Checks

```bash
pnpm typecheck
pnpm lint
pnpm test                      # reading, sums, rules, access and AI checks, on a Postgres that runs in memory
pnpm build && pnpm test:e2e    # the whole workflow in a browser, on a computer and a phone
```

The tests read the supplied emails from a `dataset/` folder. It is not in this repository, because the files are Ark
Capital's. Put `transaction_alerts.mbox` and `transaction_alerts_raw.csv` there first.

`pnpm exec tsx scripts/try-ai.ts` asks the real AI questions whose answers are known, and says which it got right. It
costs a few cents.

`node scripts/check-live.mjs` signs in to the live site, imports the emails there, compares every total and leaves the
site as it was.

## Where things are

| Folder                      | What it holds                                                                    |
| --------------------------- | -------------------------------------------------------------------------------- |
| `src/lib/banks`             | How each bank words its alerts, and the shared code that reads them              |
| `src/lib`                   | Pure logic with no database: money, balances, rules, categories, AI checks       |
| `src/server`                | Everything that touches the database: access, importing, alerts, held emails, AI |
| `src/app`, `src/components` | Pages and their parts                                                            |
| `src/db`, `drizzle`         | Tables, and the steps that create them                                           |
| `tests`, `e2e`              | Unit tests and browser tests                                                     |

## Common changes

| To do this                     | Change this                                                       |
| ------------------------------ | ----------------------------------------------------------------- |
| Add a bank                     | Write a file like `src/lib/banks/bank-a.ts` and add it to `BANKS` |
| Add an alert                   | Write a rule in `src/lib/rules.ts` and add it to `RULES`          |
| Change what an alert reacts to | The company's limits, on the Settings page                        |
| Add or change a category       | The list in `src/lib/category.ts`                                 |
| Change the AI models or budget | The `AI_` settings in `.env.example`                              |
