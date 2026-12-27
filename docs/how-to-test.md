# How to test it

**Address:** https://transaction-monitoring.olawoyindaniel15.workers.dev

The submission form has the password. It is the same for all three logins.

| Login                          | Sees                                                 | Good for                                   |
| ------------------------------ | ---------------------------------------------------- | ------------------------------------------ |
| `lead@bas-finance.example`     | Both companies, with the 200 emails already imported | Looking around                             |
| `practice@bas-finance.example` | An empty workspace of its own                        | Importing, breaking things, starting again |
| `alpha@bas-finance.example`    | Alpha Commodities only                               | Checking that Horizon is out of reach      |

Use the **practice** login for your own emails. It has the same two companies, and nothing you do there changes the
figures under the lead login. To empty it, open Settings and choose **Clear it and start again**.

## A ten-minute tour

Sign in as **practice**.

1. **Import.** On the Import page, drop in `transaction_alerts.mbox` or `transaction_alerts_raw.csv`. The result says
   what became of all 200 emails: 182 new transactions, 6 payments sent again, 5 exact copies, 4 waiting for a decision,
   1 refused by the bank and 2 not about a payment.
2. **Import it again,** then import the other file. Both times: no new transactions, and every figure stays the same.
3. **Overview.** Portfolio cash is ₦17,535,000. Each company's chart shows where cash went under its minimum. "Our
   estimate" and "The bank says" are always apart.
4. **A company.** Open Alpha Commodities. Choose a day in the bar chart, or drag across several, to see its
   transactions. Switch "What money went on" between category and name.
5. **A transaction.** Open any one. The email it came from is beside it, with the words that were read marked. Point at
   a line on the left to see where in the email it was found.
6. **An alert.** Open "A ₦7,500,000 payment was refused". It says what set it off and shows the cash at that moment.
   Choose **Looking**, write a note, then **Resolved**, which asks what you found.
7. **A doubtful email.** Choose the emails waiting for a decision. Open the one for account ••9999 and choose **Add the
   account**, or set one aside. Then choose **Undo this decision**.
8. **Limits.** In Settings, change Alpha's minimum balance. The alerts are worked out again.
9. **AI.** On a company page choose **Explain with AI**. Every reference opens its transaction. The line under the text
   says how many figures were looked up, and what was taken out. Then ask a question on the Ask page, such as "How much
   did Alpha spend on fuel?"
10. **More emails.** On the Import page, choose **Download the test emails** and import that file. It has 12 made-up
    emails, each testing something. The table below has the results to expect.

## Figures to expect

| After the 200 emails                    |                     Alpha Commodities |                        Horizon Trading |
| --------------------------------------- | ------------------------------------: | -------------------------------------: |
| Transactions                            |                    91 (39 in, 52 out) |                     91 (41 in, 50 out) |
| Money in                                |                           ₦74,300,000 |                           ₦164,300,000 |
| Money out                               |                           ₦79,645,000 |                           ₦164,420,000 |
| Net                                     |                           −₦5,345,000 |                              −₦120,000 |
| Closing balance                         |                            ₦2,655,000 |                            ₦14,880,000 |
| Lowest point                            | ₦395,000, after TXN026 on 26 December | ₦9,280,000, after HB021 on 26 December |
| Balances printed by the bank that match |                              48 of 48 |                               89 of 89 |
| Alerts                                  |                                    33 |                                      8 |

| In the 12 test emails                                       | What should happen                          |
| ----------------------------------------------------------- | ------------------------------------------- |
| Two new payments, the later one first in the file           | Both recorded, in the right order           |
| A payment, its exact copy, and the alert sent again as HTML | Counted once                                |
| The same reference with ₦2,300,000 and not ₦3,200,000       | Waits. The first one still counts           |
| A payment of ₦4,900,000 to XYZ Suppliers                    | Recorded, and Alpha falls under its minimum |
| A refused payment                                           | Raises an alert, moves no balance           |
| Account ••4321, which nobody has registered                 | Waits                                       |
| An amount in dollars                                        | Waits                                       |
| A sender at `bank-a-security.example`, who is not the bank  | Waits                                       |
| "Your December statement is ready"                          | Not about a payment                         |
| **Closing balances afterwards**                             | **Alpha ₦955,000, Horizon ₦10,080,000**     |

## Your own emails

A `.csv` needs `From` and `Body` columns. `Message-ID`, `To`, `Date`, `Subject` and `Content-Type` are used if they are
there. An `.mbox` or a single `.eml` works too. The wording has to be that of Bank A or Bank B, for example:

```text
Dear Customer,

A debit transaction has been processed on your account.
Account: ******1234
Transaction Type: DEBIT
Amount: NGN 1,000,000.00
Transaction Date: 02-Jan-2027 10:00 WAT
Narration: Transfer to Fuel supplier
Reference: TXN500
```

The sender must be `alerts@bank-a.example`, as in the supplied file. Things worth trying: a payment dated in the middle
of December, one reference with two amounts, 31 February, no reference, a different sender, a file cut in half.

## Trying to reach what you should not

Sign in as **lead**, open Horizon Trading, and copy the address. Sign out, sign in as **alpha**, and paste it. The page
says it cannot be found, the same as for a made-up address. Search, the export, alerts and the Ask page show nothing of
Horizon either. Asking "How much cash does Horizon have?" gets the answer that it can see only Alpha.
