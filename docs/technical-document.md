# Technical document

1. [Architecture and technology](#1-architecture-and-technology)
2. [Reading and checking the emails](#2-reading-and-checking-the-emails)
3. [Calculations and risk rules](#3-calculations-and-risk-rules)
4. [AI and how it is kept accurate](#4-ai-and-how-it-is-kept-accurate)
5. [Access and security](#5-access-and-security)
6. [Assumptions](#6-assumptions)
7. [Known limitations](#7-known-limitations)
8. [Production and scaling](#8-production-and-scaling)
9. [How it was tested](#9-how-it-was-tested)

## 1. Architecture and technology

```mermaid
flowchart LR
  F["Email files<br/>.mbox, .csv, .eml"] --> R["Open, decode, read<br/>with the bank's own wording"]
  R --> C{"Complete, known<br/>and not contradicted?"}
  C -- yes --> T[("Transactions")]
  C -- no --> H["Waits for a person"]
  H -- "a decision, with a reason" --> T
  T --> B["Balances and ten rules"]
  B --> P["Pages, report, CSV"]
  B --> A["AI writes and answers"]
  A --> K["Every figure and<br/>reference looked up"]
  K --> P
```

| Part     | Choice                                                       | Why                                                                                    |
| -------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| App      | Next.js 16, React 19, TypeScript                             | Pages are made on the server, so data a person may not see never reaches their browser |
| Look     | Tailwind CSS, shadcn/ui                                      | Accessible parts, one visual language                                                  |
| Database | Postgres on Neon, through Drizzle                            | Transactions, locks and unique rules do the work of keeping records correct            |
| Hosting  | Cloudflare Workers, with Hyperdrive for database connections | Starts at once, scales without servers to look after                                   |
| Sign-in  | Better Auth                                                  | Hashed passwords, sessions in the database                                             |
| AI       | Claude Sonnet 5.6 and Haiku 5.5, through OpenRouter          | One writes, the cheaper one answers questions                                          |

The code has three layers. `src/lib` is logic with no database, so it is easy to test. `src/server` is the only place that
touches the database. `src/app` shows the results. One function, in `src/server/books.ts`, loads a company with its
balances. Every page, alert, export and AI prompt gets its figures from there, so they cannot disagree.

## 2. Reading and checking the emails

**AI does not read the emails.** A bank words its alerts the same way each time, so fixed code reads them exactly, for
free, and gives the same answer every time.

1. **Open the file.** The contents decide what it is, not its name. Encodings, HTML and forwarded messages are handled
   here. The original email is kept unchanged.
2. **Recognise the email.** A fingerprint of the message ID, sender, time, subject and text finds the same email again,
   also when it comes from the other file format.
3. **Find the bank** from the sender's address. One small file per bank lists its labels and date format.
4. **Read each part:** account, direction, amount, time, description, reference, balance and status. Naira become whole
   kobo. Times are West Africa Time.
5. **Check it.** Every part must be there, make sense and point to a known account. If not, the email is held with the
   reason.
6. **Compare with what is recorded.** One payment is one account and one bank reference. The database itself refuses a
   second one.
7. **Record it** in one database step, together with the alerts it changes. If anything fails, nothing is saved.

New emails are worked through in the order they were sent, with the bank's own before forwarded ones. The order of the
file, and which file came first, make no difference.

| Found in the 200 emails          | How many | What happens                                    |
| -------------------------------- | -------: | ----------------------------------------------- |
| A payment that is complete       |      182 | Recorded once                                   |
| The same email twice             |        5 | Recognised by its fingerprint                   |
| The bank sent the alert again    |        3 | Linked to the payment as another copy           |
| Forwarded by a colleague         |        3 | The original inside is opened and compared      |
| No amount                        |        2 | Waits. The missing amount is never estimated    |
| An account nobody has registered |        2 | Waits. Adding the account reads the email again |
| A payment the bank refused       |        1 | Kept apart, raises an alert, moves no balance   |
| A notice about no payment        |        2 | Kept, and counted as such                       |

It is also ready for things these emails do not contain: a second email that contradicts the first, other currencies, a
sender that only looks like the bank, dates before the opening balance, dates that do not exist or are far later than
the email itself, amounts over ₦1 trillion, and broken files. A person can fill in a gap, choose between two versions,
or set an email aside. Each decision needs a reason, is logged, and can be undone.

Every email in a file gets a line that says what became of it, so the counts always add up to the file. Every
transaction shows the email it came from, with the words that were read marked in it.

**Categories** (fuel, storage, goods and so on) come from a fixed list of words. What fits none is shown as "Not categorised".

## 3. Calculations and risk rules

**Balance** = opening balance + money in − money out, in order of transaction time. In the same minute, the number in
the reference decides. Sums are done in whole kobo, so nothing is rounded.

Balances are worked out when they are needed and never stored. A late email therefore corrects every balance after it.

**Our estimate and the bank's balance are always shown apart.** Where an email gives a balance, the two are compared.
All 137 printed balances match, which is strong evidence that no email is missing or counted twice.

| Rule                               | It raises an alert when                                                       | Alpha | Horizon |
| ---------------------------------- | ----------------------------------------------------------------------------- | ----: | ------: |
| Below the minimum balance          | Cash falls below the company's minimum. One alert for each time it goes under |    22 |       0 |
| Large payment out                  | One payment is over the company's limit                                       |     4 |       4 |
| Payment refused by the bank        | The bank says a payment failed                                                |     1 |       0 |
| Money in and straight out          | 90% or more of a payment in leaves within 30 minutes, 3 times or more         |     1 |       1 |
| Jump in money out                  | A day is over 2 times the average of the 5 days before                        |     1 |       1 |
| Jump in activity                   | The same, for the number of transactions                                      |     1 |       1 |
| More going out than in             | 3 days in a row or more                                                       |     1 |       0 |
| Falling income                     | 3 days bring in over 30% less than the 3 days before                          |     0 |       0 |
| Too much to one payee              | Over 20% of 30 days' payments, in 3 payments or more                          |     2 |       1 |
| Our estimate and the bank disagree | A printed balance differs, so an email may be missing                         |     0 |       0 |

The minimum balance and the large payment limit come from the README that was supplied. The other limits are my own
starting points. All of them can be changed for each company, and the alerts are then worked out again.

An alert has the figures that caused it and the transactions behind it. Working alerts out again never makes a second
copy. One that no longer applies is withdrawn, but its notes are kept. A resolved alert opens again only if the event
got worse.

## 4. AI and how it is kept accurate

| Fixed code does                                                              | AI does                                                                                                                         |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Reading emails, sums, balances, categories, alerts, percentages, comparisons | Explaining what the figures mean together, ranking what matters, suggesting next steps, understanding a question in plain words |

**Summaries** (Sonnet 5.6) cover a company or the whole portfolio: what stands out, what is out of the ordinary, risks
building up, the trend, and what to do next. **Questions** (Haiku 5.5) are answered with read-only look-ups, such as
"find these transactions" or "cash at this moment". Even its additions go through a calculator in the app.

How a wrong answer is kept off the page:

1. **It gets finished figures,** never raw emails to add up.
2. **Its answer has a fixed shape,** and is checked again when it arrives.
3. **Every reference must exist,** and every amount, percentage, date and count must be in the records. A figure that
   belongs to a transaction must cite that transaction.
4. **What fails goes back once, with the reasons.** What still fails is taken out, and the page says so.
5. **Every statement links to its transactions,** so a person can open them.
6. **Emails cannot give it orders.** Their words are marked as data with a random tag, it has no tool that changes
   anything, and it sees only what the person asking may see.

A summary is kept with the figures it was written from, and marked as out of date when they change. If AI is off, busy
or over its budget, a plain summary from fixed rules takes its place, and nothing else stops working.

**Cost** is limited to $2.50 in total and $1 a day, with limits for each person. The real cost of every request is saved
and shown on the Settings page.

These checks prove that a figure is real. They cannot prove that a sentence uses it wisely, so the page asks the reader
to open the transactions before acting.

## 5. Access and security

- **Who sees what is one rule,** in `src/server/access.ts`, used by every query. Leads see their institution. Analysts
  see only the companies given to them. This covers pages, search, export, alerts, notes and AI.
- **Another company's address says "not found",** the same as one that does not exist.
- **The database keeps institutions apart as well.** A transaction cannot belong to a company of another institution.
- **Sign-in:** no public sign-up, hashed passwords, 12-hour sessions, and limits on repeated tries.
- **Email text is never run as a web page.** It is always shown as plain text. The CSV export stops cells from running as formulas.
- **Keys** are kept in Cloudflare's secret store. Each build is searched for private values before it goes live.
- **Changes to data** are accepted only from the app's own pages, and the browser is told to load nothing from elsewhere.
- **An activity log** records imports, decisions, limits and alert changes with the person and time.

## 6. Assumptions

- Opening balances are for the start of 21 December 2026. An email from before that is held.
- "Below" and "over" are strict. A figure exactly on the limit raises nothing.
- One bank reference on one account is one payment. The same reference on two accounts is two.
- The bank's own email counts for more than a forwarded copy, even if the copy arrives first.
- "Warehouse rent" is a purpose and not a name. The app says so, and does not invent a payee.
- Only naira. An amount in another currency is held, because the emails give no exchange rate.
- The newest day may not be over yet, so rules about quiet or low days leave it out.

## 7. Known limitations

- **Files are uploaded by hand.** There is no live mailbox yet.
- **A sender's address can be faked,** and an exported file holds no proof of who sent an email. Unknown senders are
  held, and only leads can import, but a perfect imitation would pass.
- **Two accounts at one bank with the same last four digits** cannot be told apart, because the emails show no more than
  those. The database refuses to register the second.
- **There is no page for managing users.** The three demo people come from the set-up script.
- **Eleven days is a short history,** so "usual" means the five days before, and there is no forecast.
- **AI wording still needs a reader,** as section 4 explains.
- There is no matching with bank statements, and alerts are not sent by email.

## 8. Production and scaling

It handles thousands of emails today. On my computer, a file of 5,000 imports in about three seconds. Loading a company
with 5,000 transactions and working out every balance takes about a tenth of a second.

| When this happens                                   | Do this                                                                                                                                             |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Real use begins                                     | Connect a mailbox, check DKIM signatures, add two-step sign-in and a page for users, encrypt email text with its own key, agree how long it is kept |
| Files get large, or many arrive                     | Import in the background from a queue. Each email is already safe to repeat                                                                         |
| A company has hundreds of thousands of transactions | Save a balance for each finished day and work forward from the last one that is still valid                                                         |
| Alerts must reach people                            | Send new high and urgent ones by email, from the same step that saves them                                                                          |
| More banks                                          | One small file for each. Alert on a rise in held emails, which means that a bank changed its wording                                                |
| Losing data is not acceptable                       | Neon can restore to an earlier moment. Practise it, and keep a copy elsewhere                                                                       |

## 9. How it was tested

- **Unit tests** cover reading, sums, every rule, importing in random orders, access and the AI checks.
- **Damaged emails:** 10,000 copies of the supplied emails, broken at random, are each read whole or not at all. The
  books stay right whatever order such emails arrive in, and no strange text can make an import slow.
- **Browser tests** go through the brief's workflow, check that every page is accessible and fits a phone, and try to
  reach another company's data. They were also run on the Cloudflare build itself with a full Postgres, where three
  imports of the same emails at the same moment still recorded each payment once.
- **A second program** in Python, `scripts/second_opinion.py`, works out the same figures with none of the app's code.
- **AI** is asked questions with known answers by `scripts/try-ai.ts`.
