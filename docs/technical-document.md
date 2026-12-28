# Technical document

1. [Architecture and technology](#1-architecture-and-technology)
2. [Ingestion and validation](#2-ingestion-and-validation)
3. [Calculations and risk detection](#3-calculations-and-risk-detection)
4. [AI and how it is kept accurate](#4-ai-and-how-it-is-kept-accurate)
5. [Access and security](#5-access-and-security)
6. [Assumptions](#6-assumptions)
7. [Known limitations](#7-known-limitations)
8. [Production and scaling](#8-production-and-scaling)
9. [How it was tested](#9-how-it-was-tested)

## 1. Architecture and technology

```mermaid
flowchart LR
  M["A connected mailbox:<br/>new emails, by themselves"] --> R["Open, decode and read<br/>with fixed rules"]
  F["Files, or a<br/>pasted notification"] --> R
  R --> A{"Is its account<br/>set up here?"}
  A -- no --> S["Ask whose account it is,<br/>and its thresholds"]
  S --> R
  A -- yes --> C{"Complete, clear and<br/>not contradicted?"}
  C -- yes --> T[("Transactions")]
  C -- no --> H["Wait for a person"]
  H -- "a decision, with a reason" --> T
  T --> B["Estimated balances<br/>and eleven risk rules"]
  B --> P["Dashboards, register,<br/>alerts, Excel and CSV"]
  B --> I["AI writes insights and<br/>reports, answers questions"]
  I --> K["Every figure and<br/>reference checked"]
  K --> P
  K --> D["The report, to read<br/>or as a PDF"]
```

| Part     | Choice                                                             | Why                                                                                    |
| -------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| App      | Next.js 16, React 19, TypeScript                                   | Pages are made on the server, so data a person may not see never reaches their browser |
| Look     | Tailwind CSS, shadcn/ui                                            | Accessible parts, one visual language                                                  |
| Database | Postgres on Neon, through Drizzle                                  | Transactions, locks and unique rules do the work of keeping records correct            |
| Hosting  | Cloudflare Workers, with Hyperdrive for database connections       | Starts at once, scales without servers to look after                                   |
| Sign-in  | Better Auth                                                        | Hashed passwords, sessions in the database                                             |
| AI       | Claude Sonnet 5.6 and Haiku 5.5, through OpenRouter                | One writes, the cheaper one answers questions                                          |
| Files    | PDF drawn with pdf-lib, Excel written by a small writer of its own | No browser is needed on the server, and 10,000 rows fit in its memory                  |

The code has three layers. `src/lib` is logic with no database, so it is easy to test. `src/server` is the only place that
touches the database. `src/app` shows the results. One function, in `src/server/books.ts`, loads a company with its
balances. Every page, alert, export and AI prompt gets its figures from there, so they cannot disagree.

**No company, bank, account, balance or threshold is written in the code.** They come from files, or from a person who
types them, and can all be corrected in the app.

## 2. Ingestion and validation

**AI does not read the notifications.** Fixed code reads them exactly, for free, and gives the same answer every time.

1. **Open the file.** The contents decide what it is, not its name: a mailbox, single emails, a table of emails, a bank
   statement, a list of accounts, or a ZIP with any of these. Encodings, HTML and forwarded messages are handled here.
   The original message is kept unchanged.
2. **Recognise the message.** A fingerprint of the message ID, sender, time, subject and text finds the same message
   again, also when it comes from another file format.
3. **Read its parts:** account, type, amount, time, description, counterparty, reference, balance and status. One list
   holds the words that banks use for each. It looks for them at the start of lines, then inside lines, then in
   sentences such as "Your account \*\*\*\*1234 has been credited with NGN 5,000.00". Amounts become whole kobo. Times
   are West Africa Time.
4. **Find the account** from the sender's address and the last digits. If it is not set up, the message waits, and the
   app lists every such account and asks which company it belongs to. It suggests what the files say, such as a list of
   accounts, or an opening balance worked out from the first balance the bank printed. A person confirms it.
5. **Check it.** Every part must be there and make sense, and the message must not contradict itself, such as a total
   that is not the amount. It must also be clear that the money moved. A payment that was declined or cancelled is kept
   as a failed one, wherever the message says so. For one that is pending or reversed, the app asks a person whether the
   money moved. Whatever is not clear waits, with the reason.
6. **Compare it with what is recorded.** One payment is one account and one bank reference. The database itself refuses
   a second one. A bank that gives no references gets one made from the account, type, amount, minute and balance, so
   its copies are still counted once.
7. **Record it** in one database step, together with the alerts it changes. If anything fails, nothing is saved.

New messages are worked through in the order they were sent, with the bank's own before forwarded ones. The order of the
file, and which file came first, make no difference.

| Found in the 200 emails       | How many | What happens                                    |
| ----------------------------- | -------: | ----------------------------------------------- |
| A complete transaction        |      182 | Recorded once                                   |
| The same email twice          |        5 | Recognised by its fingerprint                   |
| The bank sent the alert again |        3 | Linked to the transaction as another copy       |
| Forwarded by a colleague      |        3 | The original inside is opened and compared      |
| No amount                     |        2 | Waits. The missing amount is never estimated    |
| An account nobody registered  |        2 | Waits. Adding the account reads the email again |
| A payment that failed         |        1 | Kept apart, raises an alert, moves no balance   |
| Not about a payment           |        2 | Kept, and counted as such                       |

It is also ready for things these emails do not contain: a second message that contradicts the first, other currencies, a
sender that only looks like the bank, dates before the opening balance, dates that do not exist or are far later than
the email itself, amounts over ₦1 trillion, and broken files. A person can fill in a gap, choose between two versions,
or set a message aside. Each decision needs a reason, is logged, and can be undone.

Every message in a file gets a line that says what became of it, so the counts always add up to the file. Every
transaction shows the message it came from, with the words that were read marked in it.

**From a mailbox.** A lead connects one with its address and an app password, sees who writes there, and ticks the
senders that may be read. Its emails then go through the seven steps above, so the same email from a file and from the
mailbox counts once. A clock on Cloudflare has new ones read every half hour, and an open page does every ten minutes.
While no mailbox is connected, the clock leaves the database asleep.

- The app speaks IMAP, the common language of mail servers, so it works with Gmail, Yahoo, iCloud and most company mail.
  It opens folders for reading only and has no command that could change, move, delete or send anything.
- To say who writes there it asks for the sender, subject and date of each email. Only emails from the chosen senders are
  opened, and who else writes there is not kept. If a chosen bank starts to write from a new address of its own, that is
  read too. An address of that bank which was left unticked stays out.
- **A bank's address can be faked,** so the app uses the check that the mail server made when the email came in (DMARC,
  DKIM and SPF). An email that failed it waits for a person and counts in no figure. If the server checks nothing, the
  page says so before the mailbox is connected.
- What is read is saved in parts, each with the place it got to, so a lost connection costs nothing. A wrong password is
  not tried again, and the dashboard says that transactions may be missing.

**Categories** (fuel, storage, goods and so on) come from a fixed list of words. What fits none is shown as "Not
categorised".

## 3. Calculations and risk detection

**Estimated balance** = opening balance + inflows − outflows, in order of transaction time. In the same minute, the
number in the reference decides, as the supplied README asks. Sums are done in whole kobo, so nothing is rounded.

Balances are worked out when they are needed and never stored. A late notification therefore corrects every balance and
alert after it.

**The usual size of an outgoing payment** is the middle one when they are put in order of amount, so that a few very
large ones do not distort it. A day counts as below the minimum when the balance was below it at any moment, also when
it only began the day that way.

**Estimated and bank-reported balances are always shown apart.** Where a message gives a balance, the two are compared.
All 137 bank-reported balances match, which is strong evidence that nothing is missing or counted twice.

| Rule                                        | It raises an alert when                                                        | Alpha | Horizon |
| ------------------------------------------- | ------------------------------------------------------------------------------ | ----: | ------: |
| Low liquidity                               | The estimated balance falls below the company's minimum. One alert each time   |    22 |       0 |
| Large outgoing transfer                     | One transfer is over the company's threshold                                   |     4 |       4 |
| Failed payment                              | The bank says a payment failed                                                 |     1 |       0 |
| Pass-through payments                       | 90% or more of a payment in leaves within 30 minutes, 3 times or more          |     1 |       1 |
| Sudden increase in outgoing payments        | A day's outflows are over 2 times the average of the 5 days before             |     1 |       1 |
| Unusual transaction frequency               | The same, for the number of transactions                                       |     1 |       1 |
| Persistent negative net cash flow           | Outflows are higher than inflows for 3 days in a row or more                   |     1 |       0 |
| Significant drop in incoming cash flow      | Inflows over 3 days are over 30% lower than over the 3 days before             |     0 |       0 |
| Concentration of payments                   | Over 20% of 30 days' outflows go to one counterparty or purpose, in 3 payments |     2 |       1 |
| Deviation from historical behaviour         | One payment is over 2 times the largest of 3 or more earlier ones like it      |     1 |       1 |
| Estimated and bank-reported balances differ | A bank-reported balance differs from ours, so a notification may be missing    |     0 |       0 |

"Like it" means with the same counterparty, or for the same purpose where the bank gives no name. Payments with neither
are never put together.

For the supplied companies the minimum and the large transfer threshold come from the supplied README. The other
thresholds are my own starting points. All of them can be changed for each company, and the alerts are then worked out
again.

An alert has the figures that triggered it and the transactions behind it. A person can put it under review, record
observations and actions, and resolve it with the reason. Working alerts out again never makes a second copy. One that no
longer applies is withdrawn, but its notes are kept. A resolved alert opens again only if the event got worse.

## 4. AI and how it is kept accurate

| Fixed code does                                                                | AI does                                                                                                                         |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Reading messages, sums, balances, categories, alerts, percentages, comparisons | Explaining what the figures mean together, ranking what matters, suggesting next steps, understanding a question in plain words |

**Insights** (Sonnet 5.6) cover a company or the whole portfolio: a summary, unusual activity, emerging risks, cash flow
trends and recommendations.

**Reports** (Sonnet 5.6) are the longer form, for a file or a meeting: summary, financial position and liquidity, cash
flow, where money comes from and goes, risks, unusual activity, recommendations and questions for the company. AI writes
the words of each section. The app makes everything else: the key figures, tables, charts, contents, the list of
transactions cited, and a last section that states the method, the thresholds and the limits. The page and the PDF are
made from the same saved report, so they cannot differ.

**The chat** (Haiku 5.5) is on every page. It answers with read-only look-ups, such as "find these transactions" or
"balance at this moment", remembers the last four questions of the conversation, and knows which page is open, so "why
was this alert raised?" works. Even its additions go through a calculator in the app.

How a wrong answer is kept off the page:

1. **It gets finished figures,** never raw messages to add up.
2. **Insights and reports have a fixed shape,** which is checked when they arrive.
3. **Every reference must exist,** and every amount, percentage, date and count must be in the records. A figure that
   belongs to one transaction must cite that transaction.
4. **What fails goes back once, with the reasons.** What still fails is taken out, and the page says so.
5. **Statements link to their transactions,** so a person can open them.
6. **Messages cannot give it orders.** Their words are marked as data with a random tag, it has no tool that changes
   anything, and it sees only what the person asking may see.

Insights and reports are kept with the figures they were written from, and marked as out of date when these change. The
same figures are never paid for twice. If AI is off, busy or over its budget, plain words from fixed rules take its
place, the page and the PDF say so, and nothing else stops working.

**Cost** is limited to $2.50 in total and $1 in 24 hours, with limits for each person. An insight costs about 6 cents, a
report about 11, and a question a small part of a cent. The real cost of every request is saved and shown under
**Settings**. The provider is told not to keep or train on what is sent.

These checks prove that a figure is real. They cannot prove that a sentence uses it wisely, so the page asks the reader
to open the transactions before acting.

## 5. Access and security

- **Who sees what is one rule,** in `src/server/access.ts`, used by every query. Leads see every company of their
  organisation. Analysts see only the companies given to them. This covers pages, search, files
  to save, alerts, notes and AI.
- **Another company's address says "not found",** the same as one that does not exist.
- **Portfolios are apart in the database as well.** A transaction cannot belong to a company of another portfolio. A lead
  can make portfolios of their own, which nobody else can open.
- **People** are added, limited, and turned off by a lead. A new person gets a password that is shown once, and must
  choose their own before they see anything. Changing a password signs out every other device.
- **Sign-in:** no public sign-up, hashed passwords of 12 characters or more, 12-hour sessions, and limits on repeated
  tries. A wrong password and an unknown address give the same answer.
- **Email text is never run as a web page.** It is always shown as plain text. In both exports, text from an
  email can never run as a formula.
- **The password of a mailbox** is stored encrypted (AES-256-GCM). The key is not in the database, and what is stored
  opens only for that mailbox at that server. It is sent only to a server that has proved its name with a certificate, is
  never shown again, and is deleted when the mailbox is disconnected.
- **Keys** are kept in Cloudflare's secret store. Each build is searched for private values before it goes live.
- **Changes** are accepted only from the app's own pages, and the browser is told to load nothing from elsewhere.
- **An activity log** records imports, decisions, thresholds, people and alert changes, with the person and time.

## 6. Assumptions

- An opening balance is for the start of its day. A transaction from before that waits for a person.
- "Below" and "above" are strict. A figure exactly on the threshold raises nothing.
- A company can have accounts at several banks. Its balance, thresholds, alerts and AI cover all of them together, and
  each account is also shown with its own balance. The app never guesses which one a statement is for.
- One bank reference on one account is one payment. The same reference on two accounts is two.
- The bank's own email counts for more than a forwarded copy, even if the copy arrives first.
- "Warehouse rent" is a purpose and not a name. The app says so, and does not invent a counterparty.
- Only naira. An amount in another currency waits, because the notification gives no exchange rate.
- The newest day may not be over yet, so rules about quiet or low days leave it out.

## 7. Known limitations

- **Outlook and Microsoft 365 mailboxes cannot be connected directly.** Microsoft no longer accepts app passwords for
  this. A rule there can forward the bank's emails to another mailbox, or they can be loaded as a file.
- **A faked sender can pass where nobody checked.** An exported file holds no proof of who sent an email, and some mail
  servers check nothing. Unknown senders always wait, and only leads can import, but a perfect imitation would pass.
- **Two accounts at one bank with the same last four digits** cannot be told apart, because the alerts show no more than
  those. The database refuses to register the second.
- **A layout with words it has never seen** may leave parts unread. The message then waits, and is not guessed at.
- **Statements in Excel or PDF** have to be saved as a `.csv` before they are imported.
- **The PDF has no tags for screen readers.** The same report on the page is accessible.
- **One import takes 8 MB,** with up to 5,000 emails in a file, or a ZIP that unpacks to 16 MB. More has to be split.
- **Naira and West Africa Time only.**
- **No email is sent.** A lead hands over a new password themselves, and alerts are seen in the app.
- **Eleven days is a short history,** so "usual" means the five days before, and there is no forecast.
- **AI wording still needs a reader,** as section 4 explains.

## 8. Production and scaling

It handles thousands of messages today. On my computer a file of 5,000 imports in about six seconds, and loading a company
with 5,000 transactions, with every balance worked out, takes about a fifth of a second. The largest import it accepts,
10,000 emails in one ZIP, was also tried on Cloudflare's own runtime with its memory limited. It took 11 seconds and at most
94 of the 128 MB there are, and every total was right. For those 10,000 transactions the Excel workbook (1 MB) and the PDF
report take about a second each. The program itself takes 9 MB of the memory. It took 26 until the build began to write
letters like "₦" as codes, because a single one makes every letter of a program take two bytes (`scripts/one-byte.mjs`).

| When this happens                                   | Do this                                                                                                                                                    |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Real use begins                                     | Add two-step sign-in, let Google and Microsoft mailboxes connect without an app password, encrypt message text with its own key, agree how long it is kept |
| Files get large, or many arrive                     | Import in the background from a queue. Each message is already safe to repeat                                                                              |
| A company has hundreds of thousands of transactions | Save a balance for each finished day and work forward from the last one that is still valid                                                                |
| Alerts must reach people                            | Send new high and urgent ones by email, from the same step that saves them                                                                                 |
| Many banks are connected                            | Alert on a rise in messages that wait, which means that a bank changed its wording. Add new words to one list                                              |
| Losing data is not acceptable                       | Neon can restore to an earlier moment. Practise it, and keep a copy elsewhere                                                                              |

## 9. How it was tested

- **Unit tests** cover reading, sums, every rule, importing in random orders, access, people and the AI checks.
- **Damaged emails:** 10,000 copies of the supplied emails, broken at random, are each read whole or not at all. The
  books stay right whatever order such emails arrive in, and no strange text can make an import slow.
- **Other companies and banks,** made up for the tests only, load into an empty portfolio with other layouts. A separate
  program gives the same totals.
- **The mailbox** is tested against a small mail server made for the tests, which writes down every command it gets. The
  200 emails were also read from a real one (Dovecot): the same figures as from the file, and all 200 still unread.
- **The report** is read back out of its PDF, and its figures, page numbers and links are compared with what they should
  be. It is also made for a company with one transaction and one with 10,000, and with 41 lengths of text, to see that
  no heading ever stands at the foot of a page without its table.
- **The workbook** is read back too, and compared with the records row by row. Microsoft's own validator found no fault
  in it, and LibreOffice worked out every formula again with the same results.
- **Browser tests** go through the brief's workflow, sign-in, people and passwords, a mailbox, the chat, and both files.
  They check that every page is accessible and fits a computer, a tablet and a phone, and try to reach another company's
  data. They were also run on the Cloudflare build itself with a full Postgres.
- **A second program** in Python, `scripts/second_opinion.py`, works out the figures of the supplied emails with none of
  the app's code.
- **AI** is asked questions with known answers by `scripts/try-ai.ts`.
