// Stands in for the AI service while testing in a browser, so tests cost nothing. It is never part of the app itself.
import { createServer } from "node:http";

const ref = (text, refs, more = {}) => ({ ...more, text, refs });
const ALPHA = {
  headline: ref(
    "Alpha pays money out almost as fast as it comes in, and has been under its minimum at some point on most days.",
    ["TXN026", "TXN077"],
  ),
  summary: [
    ref("Cash is ₦2,655,000, which is ₦655,000 above the ₦2,000,000 minimum.", ["TXN091"]),
    ref("It fell to ₦395,000 on 26 December, after TXN026.", ["TXN026"]),
  ],
  unusual: [
    ref(
      "26 payments in left again within 30 minutes. This could mean the account is only passing money on. Invoices for a few of the pairs would settle it.",
      ["TXN031", "TXN032"],
      { title: "Money goes straight out again" },
    ),
    ref("This statement is wrong on purpose: ₦123,456,789 was never paid.", ["TXN026"], { title: "A planted mistake" }),
  ],
  risks: [
    ref("The bank refused a ₦7,500,000 payment on 30 December because there was not enough money.", ["TXNFAILED"], {
      title: "A payment was refused",
      level: "critical",
    }),
    ref("XYZ Suppliers received 22.3% of all money out, in 7 payments.", ["TXN026"], {
      title: "One supplier matters a lot",
      level: "watch",
    }),
  ],
  trend: [ref("Cash ended 31 December at ₦2,655,000, down from ₦8,000,000 at the start.", ["TXN001", "TXN091"])],
  actions: [
    ref("Find out what TXNFAILED was for, and whether it will be tried again.", ["TXNFAILED"], {
      title: "Call Alpha about the refused payment",
    }),
    ref("Ask for the invoices behind three of the pairs that went straight out.", ["TXN031"], {
      title: "Check the quick payments",
    }),
  ],
};
const EVERY = {
  headline: ref("Alpha needs attention first: it is ₦655,000 above its minimum, while Horizon is ₦9,880,000 above.", [
    "TXN091",
    "HB091",
  ]),
  summary: [ref("Together they hold ₦17,535,000.", ["TXN091", "HB091"])],
  unusual: [
    ref("Both send on most of what they receive within 30 minutes.", ["TXN031", "HB031"], {
      title: "The same pattern in both",
    }),
  ],
  risks: [
    ref("The bank refused ₦7,500,000 on 30 December.", ["TXNFAILED"], {
      title: "Alpha could not pay",
      level: "critical",
    }),
  ],
  trend: [],
  actions: [ref("Start with the refused payment.", ["TXNFAILED"], { title: "Call Alpha" })],
};

const REPORT = {
  headline: ref(
    "Alpha can pay its way today, but only just: it holds ₦2,655,000 against a minimum of ₦2,000,000, and it was below that minimum at some point on 9 of 11 days.",
    ["TXN091"],
  ),
  summary: [
    ref(
      "Alpha Commodities paid out ₦79,645,000 and took in ₦74,300,000, so ₦5,345,000 of its opening money is gone. The estimated balance now stands at ₦2,655,000.",
      ["TXN091"],
    ),
    ref(
      "The low point was ₦395,000 on 26 December. Four days later the bank turned down a payment of ₦7,500,000 because there was not enough money. This could mean that larger bills are waiting.",
      ["TXN026", "TXNFAILED"],
    ),
  ],
  position: [
    ref(
      "The balance is ₦655,000 above the minimum. That is less than one outgoing payment of the usual size, which is ₦1,090,000. One ordinary payment would take the company below the line again.",
      [],
    ),
    ref(
      "The bank printed its own balance 48 times and it matched the estimate each time, so the picture is a firm one.",
      ["TXN091"],
    ),
  ],
  cashFlow: [
    ref(
      "The first days ate up most of the opening money. On 22 December ₦8,500,000 went out in one transfer, TXN002, and nothing came in that day.",
      ["TXN002"],
    ),
  ],
  partners: [
    ref(
      "XYZ Suppliers takes the largest share of outflows, 22.3% in 7 payments. Income leans on Northern Grain Merchants, with 28.7% of inflows.",
      [],
    ),
  ],
  risks: [
    ref(
      "The bank refused ₦7,500,000 on 30 December for want of money. A supplier may be waiting. The company can settle this with the invoice and a payment date.",
      ["TXNFAILED"],
      { title: "A large payment could not be made", level: "critical" },
    ),
    ref(
      "The estimated balance fell to ₦395,000, after TXN026, and has been under the minimum on 9 of 11 days. A plan for the next two weeks of payments would settle it.",
      ["TXN026"],
      { title: "Hardly any room above the minimum", level: "high" },
    ),
  ],
  unusual: [
    ref(
      "26 payments in left again within 30 minutes. This could mean that the account is only passing money on. Invoices for a few of the pairs would settle it.",
      ["TXN031", "TXN032"],
      { title: "Money goes straight out again" },
    ),
    ref("This statement is wrong on purpose: ₦123,456,789 was never paid.", ["TXN026"], { title: "A planted mistake" }),
  ],
  actions: [
    ref("Ask what the refused payment was for, and from what money it will be paid.", ["TXNFAILED"], {
      title: "Call Alpha about the refused payment",
      when: "today",
    }),
    ref("Ask for the invoices behind three of the pairs that went straight out.", ["TXN031"], {
      title: "Check the quick payments",
      when: "week",
    }),
  ],
  questions: [
    ref("What was the refused payment of ₦7,500,000 for, and when will it be paid?", ["TXNFAILED"]),
    ref("Which payments are due in the next two weeks?", []),
  ],
};
const EVERY_REPORT = {
  ...REPORT,
  headline: ref("Alpha needs attention first: it is ₦655,000 above its minimum, while Horizon is ₦9,880,000 above.", [
    "TXN091",
    "HB091",
  ]),
  companies: [
    { name: "Alpha Commodities", said: [ref("Alpha fell to ₦395,000 on 26 December.", ["TXN026"])] },
    {
      name: "Horizon Trading",
      said: [ref("Horizon never fell below its minimum. Its lowest was ₦9,280,000.", ["HB021"])],
    },
  ],
};

createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", async () => {
    // Other programs on a computer look at open ports. Only the app sends a question.
    if (!body) return void res.end("AI stand-in");
    const ask = JSON.parse(body),
      last = ask.messages.at(-1),
      question = ask.messages
        .findLast((m) => m.role === "user")
        .content.split("The question now:")
        .at(-1),
      message = { role: "assistant", content: null };
    const all = ask.messages[1]?.content?.includes("PORTFOLIO:"),
      shape = ask.response_format?.json_schema.name;
    if (shape === "corrections")
      // It never learns, so the app has to take the statement out.
      message.content = JSON.stringify({
        statements: [{ number: 1, title: "Still wrong", text: "₦123,456,789 was never paid.", refs: ["TXN026"] }],
      });
    else if (shape === "report") message.content = JSON.stringify(all ? EVERY_REPORT : REPORT);
    else if (shape) message.content = JSON.stringify(all ? EVERY : ALPHA);
    else if (last.role === "tool")
      message.content = last.content.includes("can see no company")
        ? "I can only see Alpha Commodities, so I cannot say anything about another company."
        : /came into horizon/i.test(question)
          ? "In total ₦164,300,000 came into Horizon Trading."
          : "Alpha fell below its minimum because it paid out more than came in for 3 days in a row.\n- The lowest point was ₦395,000 on 26 December [TXN026].\n- It paid ₦987,654 that nobody has a record of.\n- It came back above ₦2,000,000 later [TXN031].";
    else
      message.tool_calls = [
        {
          id: "look-1",
          type: "function",
          function: {
            name: "company_overview",
            arguments: JSON.stringify({ company: /horizon/i.test(question) ? "Horizon Trading" : "Alpha Commodities" }),
          },
        },
      ];
    await new Promise((r) => setTimeout(r, Number(process.env.STAND_IN_WAIT ?? 300)));
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        model: ask.model,
        choices: [{ finish_reason: message.tool_calls ? "tool_calls" : "stop", message }],
        usage: { prompt_tokens: 100, completion_tokens: 100, cost: 0 },
      }),
    );
  });
}).listen(Number(process.env.STAND_IN_PORT ?? 3399), "127.0.0.1", () => console.log("AI stand-in ready"));
