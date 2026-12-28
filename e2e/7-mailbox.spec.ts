import { expect, test, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { checked, letters, mailServer, type MailServer } from "../tests/mail-server";
import { otherPortfolio } from "../tests/made-up/portfolio";
import { accessible, as, complaints, figure, fits, newPortfolio } from "./helpers";

/** A mailbox on a mail server of our own, which writes down everything it is asked. */
test.describe.configure({ mode: "serial" });
const HOST = "mail.company.example",
  ADDRESS = "alerts@company.example";
let page: Page, said: string[], server: MailServer;
const letter = (from: string, subject: string, body = "Hello") =>
  `From: ${from}\r\nTo: ${ADDRESS}\r\nSubject: ${subject}\r\nDate: Thu, 05 Nov 2026 09:00:00 +0100\r\nMessage-ID: <${subject.replace(/\W/g, "")}@x>\r\n\r\n${body}\r\n`;

test.beforeAll(async ({ browser }) => {
  server = await mailServer({ address: ADDRESS, password: "right one", port: Number(process.env.E2E_MAIL_PORT) });
  const zip = unzipSync(otherPortfolio());
  server.deliver([letter("Obi <obi@friends.example>", "Dinner?"), letter("Shop <news@shop.example>", "New shoes")], {
    day: "2026-11-04",
  });
  server.deliver(
    letters(zip["bank_notifications.mbox"]).map((raw) =>
      checked(raw, "pass", /@(bank-\w\.example)/.exec(raw)?.[1] ?? "x"),
    ),
    { day: "2026-11-05" },
  );
  server.deliver([letter("Shop <news@shop.example>", "Winter sale")], { folder: "Shopping", day: "2026-11-05" });
  page = await as(browser, "lead", { viewport: { width: 1360, height: 900 } });
  said = complaints(page);
});
test.afterAll(async () => {
  await server?.close();
  expect(said).toEqual([]);
});

const signIn = async (password: string) => {
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Look inside" }).click();
};
const mailboxes = () => page.locator("#mailboxes");

test("a mailbox is connected, and only the chosen senders are read", async () => {
  await newPortfolio(page, "Mailbox trial");
  // The list of accounts comes first, so the emails find their companies.
  await page.goto("/import");
  const list = strFromU8(unzipSync(otherPortfolio())["README.txt"]);
  await page
    .getByLabel("Choose files to import")
    .setInputFiles({ name: "accounts.txt", mimeType: "text/plain", buffer: Buffer.from(list) });
  await page.getByRole("button", { name: /^Add these 3 accounts/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Portfolio dashboard" })).toBeVisible();

  await page.goto("/import");
  await mailboxes().getByRole("link", { name: "Connect a mailbox" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Connect a mailbox" })).toBeVisible();
  // What is missing is said beside the field, before anybody is called.
  await page.getByRole("button", { name: "Look inside" }).click();
  await expect(page.getByText("Enter the address of the mailbox, such as")).toBeVisible();
  expect(server.asked).toEqual([]);

  // The provider is known from the address, and one that cannot work says so at once.
  await page.getByLabel("Address of the mailbox").fill("someone@yahoo.com");
  await expect(page.getByRole("radio", { name: "Yahoo Mail" })).toBeChecked();
  await page.getByLabel("Address of the mailbox").fill("someone@outlook.com");
  await expect(page.getByText("This one cannot be connected directly")).toBeVisible();
  await expect(page.getByRole("button", { name: "Look inside" })).toHaveCount(0);

  await page.getByLabel("Address of the mailbox").fill(ADDRESS);
  await page.getByRole("radio", { name: "Another provider" }).check();
  await page.getByLabel("Mail server").fill(HOST);
  await accessible(page, "the first step");
  await signIn("wrong one");
  await expect(page.getByRole("alert").filter({ hasText: "did not accept this address and password" })).toBeVisible();
  await signIn("right one");
  await expect(page.getByRole("heading", { name: `${ADDRESS} is open` })).toBeFocused();
  await expect(page.getByLabel("Emails since")).toHaveValue("2026-11-02");
  await expect(page.getByText(", 3 of 5 ticked")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /^Bank C Alerts/ })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /^Obi/ })).not.toBeChecked();
  const noChecks = page.getByText("Fakes cannot be spotted here");
  await expect(noChecks).toHaveCount(0);
  await accessible(page, "the second step");
  // In another folder, no email says that anybody checked who sent it.
  await page.getByLabel("Folder", { exact: true }).selectOption("Shopping");
  await expect(noChecks).toBeVisible();
  await expect(page.getByText(", 0 of 1 ticked")).toBeVisible();
  await accessible(page, "a folder without checks");
  await page.getByLabel("Folder", { exact: true }).selectOption("Inbox");
  await expect(page.getByText(", 3 of 5 ticked")).toBeVisible();
  expect(server.opened).toEqual([]);

  await page.getByRole("button", { name: "Connect and read 128 emails" }).click();
  // Reading an address is not the same as trusting it, so nothing counts until somebody says whose it is.
  await expect(page.getByRole("heading", { name: "Addresses that are new here" })).toBeVisible({ timeout: 30_000 });
  for (const bank of ["Bank C", "Bank D", "Bank E"])
    await page.getByRole("checkbox", { name: `Yes, this is ${bank}’s address` }).check();
  await page.getByRole("button", { name: "Confirm and read the notifications" }).click();
  // The same figures as from a file with these emails.
  await expect(figure(page, "Estimated balance")).toHaveText("₦17,685,000", { timeout: 30_000 });
  await expect(figure(page, "Transaction volume")).toHaveText("120");
  await expect(figure(page, "Outstanding risk alerts")).toHaveText("22");
  expect(server.opened).toHaveLength(128);
  expect(server.asked.join("\n")).not.toMatch(/SELECT|STORE|COPY|MOVE|EXPUNGE|APPEND|DELETE/);
});

test("new emails come in, and a fake one waits for a person", async () => {
  const text = (ref: string, amount: string) =>
    server.folders.INBOX.letters
      .find((l) => /bank-c/.test(l.raw) && /CREDIT|credit/i.test(l.raw))!
      .raw.replace(/^Authentication-Results:[^]*?\r\n(?!\s)/, "")
      .replace(/Message-ID: <[^>]*>/i, `Message-ID: <${ref}@x>`)
      .replace(/\b[A-Z]{1,4}[-/]?\d{4,}\b/g, (r) => (/^NGN/.test(r) ? r : ref))
      .replace(/\d{1,3}(?:,\d{3})+\.\d{2}/, amount);
  server.deliver([checked(text("CC990001", "10,000.00"), "pass", "bank-c.example")], { day: "2026-12-28" });
  await page.goto("/import");
  await expect(mailboxes()).toContainText("Inbox, 3 senders, since 2 Nov 2026. 128 emails read");
  await mailboxes()
    .getByRole("button", { name: `Check ${ADDRESS} now` })
    .click();
  await expect(page.getByText("1 email read: 1 new transaction.")).toBeVisible();
  await expect(mailboxes()).toContainText("129 emails read");
  server.deliver([checked(text("CC990002", "90,000,000.00"), "fail", "bank-c.example")], { day: "2026-12-28" });
  await mailboxes()
    .getByRole("button", { name: `Check ${ADDRESS} now` })
    .click();
  await expect(page.getByText("1 email read: 1 to review.")).toBeVisible();
  await page.goto("/held");
  await page
    .getByRole("link", { name: /Sender not confirmed/ })
    .first()
    .click();
  await expect(page.getByText("could not confirm that bank-c.example sent it, so it may be a fake")).toBeVisible();
  await expect(page.getByText("It is real")).toBeVisible();
  await accessible(page, "a possible fake");
});

test("trouble is said where people look, and is put right with a new password", async () => {
  server.password = "a newer one";
  await page.goto("/import");
  await mailboxes()
    .getByRole("button", { name: `Check ${ADDRESS} now` })
    .click();
  await expect(mailboxes()).toContainText("did not accept this address and password");
  await accessible(page, "a mailbox in trouble");
  await page.goto("/");
  await page.getByRole("link", { name: `${ADDRESS} cannot be read` }).click();
  await mailboxes().getByRole("link", { name: "Connect it again" }).click();
  await expect(page.getByLabel("Address of the mailbox")).toHaveValue(ADDRESS);
  await expect(page.getByLabel("Mail server")).toHaveValue(HOST);
  await signIn("a newer one");
  // It knows these banks now, and what is ticked is still up to the person.
  await expect(page.getByRole("checkbox", { name: /^Bank D/ })).toBeChecked();
  await page.getByRole("radio", { name: /^Every email in this folder/ }).check();
  await page.getByRole("radio", { name: /^Only from the senders I tick/ }).check();
  await page.getByRole("button", { name: "Connect and read 130 emails" }).click();
  await expect(page.getByText("Nothing new: all 130 emails were here already.")).toBeVisible({ timeout: 30_000 });
  await expect(mailboxes()).toContainText("Checked");
  await expect(mailboxes().getByRole("listitem")).toHaveCount(1);
});

test("it can be paused and disconnected, and the transactions stay", async () => {
  await page.goto("/import");
  await mailboxes().getByRole("button", { name: "Pause" }).click();
  await expect(mailboxes()).toContainText("Paused since");
  await mailboxes().getByRole("button", { name: "Go on reading" }).click();
  await expect(mailboxes()).toContainText("Checked");
  await mailboxes().getByRole("button", { name: "Disconnect" }).click();
  await page.getByRole("button", { name: "Yes, disconnect it" }).click();
  await expect(page.getByText("is disconnected, and its password is deleted.")).toBeVisible();
  await expect(mailboxes().getByRole("link", { name: "Connect a mailbox" })).toBeVisible();
  await page.goto("/");
  await expect(figure(page, "Transaction volume")).toHaveText("121");
  await page.goto("/settings?part=activity");
  await expect(page.getByText(`Disconnected the mailbox ${ADDRESS}`)).toBeVisible();
});

test("on a phone, and with emails from accounts nobody has set up", async ({ browser }) => {
  const phone = await as(browser, "lead", {
    viewport: { width: 375, height: 740 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  await page.goto("/");
  await newPortfolio(page, "Mailbox on a phone");
  await phone.context().addCookies(await page.context().cookies());
  await phone.goto("/import");
  await fits(phone, 375, "the import page");
  await phone.locator("#mailboxes").getByRole("link", { name: "Connect a mailbox" }).click();
  await phone.getByLabel("Address of the mailbox").fill(ADDRESS);
  await phone.getByRole("radio", { name: "Another provider" }).check();
  await phone.getByLabel("Mail server").fill(HOST);
  await fits(phone, 375, "the first step");
  await accessible(phone, "the first step on a phone");
  await phone.getByLabel("Password", { exact: true }).fill("a newer one");
  await phone.getByRole("button", { name: "Look inside" }).click();
  await phone.getByLabel("Emails since").fill("2026-11-03");
  await phone.getByLabel("Folder", { exact: true }).focus();
  await expect(phone.getByRole("heading", { name: /^Senders since 3 Nov 2026/ })).toBeVisible();
  await expect(phone.getByText("Fakes cannot be spotted here")).toHaveCount(0);
  await fits(phone, 375, "the second step");
  await accessible(phone, "the second step on a phone");
  await phone.getByRole("button", { name: /^Connect and read 1\d\d emails$/ }).click();
  await expect(phone.getByRole("heading", { name: "Set up the accounts in these notifications" })).toBeVisible({
    timeout: 30_000,
  });
  await phone.goto("/import");
  await fits(phone, 375, "a connected mailbox");
  await phone.context().close();
});
