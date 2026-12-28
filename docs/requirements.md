# The brief, line by line

Where each requirement is in the app, and what checks it. The names in the last column are test files: those starting
with a number are in `e2e/` and use the app in a browser, the others are in `tests/`.

## A. Data ingestion and integration

| The brief asks for                              | In the app                                                                                                                            | Checked by                            |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Upload the supplied dataset                     | **Import notifications** takes the ZIP, the `.mbox`, the `.csv`, single `.eml` files, and pasted text                                 | `1-workflow`, `portfolio`             |
| Extract transaction information                 | Account, type, amount, date and time, description, counterparty, reference, balance and status                                        | `dataset`, `read`, `formats`          |
| Associate with company and bank account         | By the bank's address and the last four digits. An account nobody has added waits, and the app asks whose it is                       | `1-workflow`, `other-portfolio`       |
| Standardise different formats                   | Plain text and HTML, several date and amount styles, and other banks' wording become one kind of record                               | `formats`, `banks`, `read`            |
| Validate before recording                       | A transaction is recorded only when it is complete, clear, and contradicted neither by itself nor by another email                    | `read`, `outcome`, `damaged`, `extra` |
| Handle data-quality issues                      | Copies count once. Failed and declined payments move no balance. Unclear ones wait under **Need review**, with the reason             | `dataset`, `outcome`, `1-workflow`    |
| Persistent database                             | Postgres. An import is saved whole or not at all                                                                                      | `extra`                               |
| Traceability to the original email              | Every transaction opens its email, with the words it was read from marked                                                             | `trace`, `1-workflow`                 |
| Additional notifications, existing records safe | New, late, repeated and contradicting emails. Any order gives the same result                                                         | `more-emails`, `orders`               |
| Email provider integration (not mandatory)      | **Connect a mailbox**, on **Import notifications**: Gmail, Yahoo, iCloud, or any provider with IMAP. New emails come in by themselves | `7-mailbox`, `mailbox`, `clock`       |

## B. Transaction management

| The brief asks for                                   | In the app                                                                                                             | Checked by                       |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| All ten details, where available                     | Columns of **Transactions**, and the page of each transaction. "Not given" where the bank is silent                    | `dataset`, `1-workflow`          |
| Search and filter by company, account, type and date | All four, and also category, reference, name, words and exact amount. The result can be exported to Excel or as `.csv` | `filters`, `1-workflow`, `excel` |

## C. Dashboard

| The brief asks for                    | In the app                                                                                                                                         | Checked by                  |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Portfolio and company level           | **Dashboard**, and a page for each company, with the same figures                                                                                  | `1-workflow`                |
| The eight figures and lists           | Total inflows, total outflows, net cash flow, estimated balance, transaction volume, cash flow trend, recent transactions, outstanding risk alerts | `dataset`, `4-other-data`   |
| Estimated apart from bank-reported    | Two columns, never mixed. The app says whether they match, and raises an alert when they do not                                                    | `dataset`, `extra`          |
| Updates as transactions are processed | Nothing is stored: every page works its figures out from the transactions                                                                          | `more-emails`, `1-workflow` |

## D. Risk monitoring

| The brief asks for                                                                                                         | In the app                                                                                            | Checked by            |
| -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------- |
| Low liquidity (required)                                                                                                   | The estimated balance falls below the company's minimum                                               | `dataset`, `extra`    |
| Unusually large outgoing transfers (required)                                                                              | One transfer is over the company's threshold                                                          | `dataset`, `extra`    |
| Falling income, negative net cash flow, sudden increases, unusual frequency, concentration, unusual behaviour (encouraged) | All six, and three more: failed payments, money passed straight on, and a bank balance that disagrees | `dataset`, `extra`    |
| Thresholds at company level                                                                                                | **Edit** on the company's page, or **Settings**. Alerts are worked out again at once                  | `extra`, `accounts`   |
| Enough information to investigate                                                                                          | What triggered it, the rule, the balance at that moment, the transactions behind it, and a chart      | `1-workflow`          |
| Review, record observations, resolve                                                                                       | Open, under review or resolved, with observations and actions. Resolving asks what settled it         | `1-workflow`, `extra` |

## E. AI-powered financial intelligence

| The brief asks for                                                             | In the app                                                                                                                           | Checked by                                                    |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| Summaries, unusual activity, emerging risks, cash flow trends, recommendations | **AI insights**, with a part for each, for a company or the whole portfolio                                                          | `ai`, `1-workflow`                                            |
| References to the transactions behind it                                       | Every statement links to its transactions                                                                                            | `ai-check`, `1-workflow`                                      |
| Questions in natural language (encouraged)                                     | **Ask AI**, at the bottom right of every page. It looks the answer up, and follow-up questions work                                  | `ai`, `6-chat`                                                |
| Automated portfolio monitoring reports (encouraged)                            | **Reports**, for a company or the portfolio. AI writes them from finished figures, and they are saved as a PDF                       | `report`, `8-files`                                           |
| Accuracy, reliability, explainability                                          | Every figure and reference is checked against the records before it is shown. What does not match is taken out, and the page says so | `ai-check`, `ai`                                              |
| Code or AI                                                                     | Code reads the emails, does every sum and raises every alert. AI only explains                                                       | [Why](technical-document.md#4-ai-and-how-it-is-kept-accurate) |

## F. Security and architecture

| The brief asks for                | In the app                                                                                                                                                | Checked by                      |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Authentication and access control | Email and password, two roles, one-time passwords for new people, a limit on guesses                                                                      | `2-access`, `5-people`          |
| Separation of company records     | An analyst reaches only the companies they were given, in pages, search, exports, reports and AI alike                                                    | `2-access`, `8-files`, `extra`  |
| Data protection                   | Passwords are hashed, and the password of a mailbox is encrypted. Pages are made on the server, so records a person may not see never reach their browser | `2-access`, `mailbox`           |
| Integrity and accuracy            | Whole kobo, never decimals. Unique rules in the database, one import at a time, a log of who did what                                                     | `extra`, `orders`               |
| API keys and credentials          | Kept as secrets on Cloudflare. None is in the code, its history or the build                                                                              | `scripts/check-build.mjs`       |
| Error handling and reliability    | Files that cannot be read get a clear message and save nothing. Without AI, fixed rules write the insight                                                 | `damaged`, `ai`, `4-other-data` |
| Scalability and maintainability   | [How it would grow](technical-document.md#8-production-and-scaling)                                                                                       |                                 |

## The workflow in section 5

`e2e/1-workflow.spec.ts` goes through all eight steps in a browser, from an empty portfolio: import, review, company
profiles, the portfolio, investigating an alert, AI insights and recommendations, recording observations and actions, and
importing more. [How to test it](how-to-test.md) is the same for a person.

## Optional features in section 6

| Built                                                                                                                                                                                                     | Not built                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Automated email inbox integration, bank statements as `.csv`, transaction categories, counterparty analysis, alerts in the app, exportable reports (PDF), and transactions as an Excel workbook or `.csv` | Forecasting, loan repayment monitoring, alerts by email, anomaly rules that learn |
