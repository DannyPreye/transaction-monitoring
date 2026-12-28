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
    if (ask.response_format)
      message.content = JSON.stringify(ask.messages[1].content.includes("PORTFOLIO:") ? EVERY : ALPHA);
    else if (last.role === "tool")
      message.content = last.content.includes("can see no company")
        ? "I can only see Alpha Commodities, so I cannot say anything about another company."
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
