import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import type { Limits } from "@/lib/limits";
import type { Listed } from "@/lib/registry";
import type { AlertFacts } from "@/lib/rules";
import type { StoredParts } from "@/lib/stored";
import type { Insight, Step } from "@/lib/insight";
import type { Report, Words } from "@/lib/report";

const at = (name: string) => timestamp(name, { withTimezone: true });
const id = () => uuid("id").primaryKey().defaultRandom();
/** Money is whole kobo. */
const kobo = (name: string) => bigint(name, { mode: "number" });

export const role = pgEnum("role", ["lead", "analyst"]);
export const direction = pgEnum("direction", ["credit", "debit"]);
export const emailResult = pgEnum("email_result", ["posted", "copy", "held", "failed", "notice", "dismissed"]);
export const lineResult = pgEnum("line_result", ["posted", "copy", "repeat", "held", "failed", "notice", "unreadable"]);
export const holdReason = pgEnum("hold_reason", [
  "sender",
  "currency",
  "amount",
  "status",
  "details",
  "account",
  "early",
  "conflict",
]);
export const severity = pgEnum("severity", ["watch", "high", "critical"]);
export const alertStatus = pgEnum("alert_status", ["open", "looking", "resolved"]);
export const noteKind = pgEnum("note_kind", ["note", "action", "status", "system"]);

/** A financial institution. Everything below belongs to exactly one, and never crosses to another. */
export const institutions = pgTable("institutions", {
  id: id(),
  name: text("name").notNull(),
  /** Its own email domain. Alerts forwarded from here are trusted; forwarded from elsewhere, they wait for a person. */
  domain: text("domain").notNull(),
  /** Whoever made it, for a workspace a person added themselves. Nobody else can open it. */
  ownerId: text("owner_id").references((): AnyPgColumn => user.id, { onDelete: "cascade" }),
  /** The accounts named in a README that came with the emails. They fill in the form that adds accounts. */
  listed: jsonb("listed").$type<Listed[]>().notNull().default([]),
  /** Older names of banks, each with its name now. Statements loaded before a correction still use the older one. */
  bankAliases: jsonb("bank_aliases").$type<Record<string, string>>().notNull().default({}),
  createdAt: at("created_at").notNull().defaultNow(),
});

/** The banks of a portfolio, by the addresses they write from. People add them. None is built into the app. */
export const banks = pgTable(
  "banks",
  {
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    /** Where the bank writes from. An email from anywhere else is never treated as this bank's. */
    domain: text("domain").notNull(),
    /** Its name, which is also how accounts and emails refer to it. One bank may write from several domains. */
    bank: text("bank").notNull(),
    /** None of its emails has a reference, so the app makes one from what they do say. */
    noRefs: boolean("no_refs").notNull().default(false),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.institutionId, t.domain] })],
);

/**
 * Mailboxes that are read by themselves. What is read from each one is settled when it is connected, by somebody who
 * has its password. To read anything else from it, that password has to be given again.
 */
export const mailboxes = pgTable(
  "mailboxes",
  {
    id: id(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    address: text("address").notNull(),
    host: text("host").notNull(),
    /** Its password, encrypted. It never goes to a browser or into a log. */
    secret: text("secret").notNull(),
    /** The folder as the server knows it, and as a person reads it. */
    folder: text("folder").notNull(),
    folderName: text("folder_name").notNull(),
    /** Every email in the folder is opened. If not, only those from `senders`. */
    everyone: boolean("everyone").notNull(),
    senders: jsonb("senders").$type<string[]>().notNull(),
    /** Domains of those senders that are nobody else's. A new address there counts as the same sender, */
    domains: jsonb("domains").$type<string[]>().notNull(),
    /** unless it was there already and was not chosen. */
    skip: jsonb("skip").$type<string[]>().notNull(),
    /** Chosen senders whose emails the mailbox's own server could not confirm. For anyone else that is a warning. */
    loose: jsonb("loose").$type<string[]>().notNull(),
    since: date("since").notNull(),
    /** How far it has been read. The number means something only while the folder's `validity` stays the same. */
    validity: kobo("validity"),
    lastSeen: kobo("last_seen").notNull().default(0),
    /** How many emails were taken from it. */
    taken: integer("taken").notNull().default(0),
    checkedAt: at("checked_at"),
    newAt: at("new_at"),
    pausedAt: at("paused_at"),
    /** What went wrong the last time, and since when. */
    trouble: text("trouble"),
    troubleAt: at("trouble_at"),
    /** Trying again is of no use before a person has done something, such as giving a new password. */
    stopped: boolean("stopped").notNull().default(false),
    /** Somebody is reading it until then, so nobody else starts. */
    busyUntil: at("busy_until"),
    connectedBy: text("connected_by").references(() => user.id, { onDelete: "set null" }),
    connectedAt: at("connected_at").notNull().defaultNow(),
  },
  (t) => [unique("mailbox_once").on(t.institutionId, t.address, t.folder), index("mailbox_checked").on(t.checkedAt)],
);

export const companies = pgTable(
  "companies",
  {
    id: id(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    limits: jsonb("limits").$type<Partial<Limits>>().notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("company_name").on(t.institutionId, sql`lower(${t.name})`),
    // Lets other tables prove, in the database itself, that their company is in the same institution.
    unique("company_in_institution").on(t.id, t.institutionId),
  ],
);

export const accounts = pgTable(
  "accounts",
  {
    id: id(),
    institutionId: uuid("institution_id").notNull(),
    companyId: uuid("company_id").notNull(),
    bank: text("bank").notNull(),
    last4: text("last4").notNull(),
    opening: kobo("opening").notNull(),
    /** The opening balance is for the start of this day. */
    openedOn: date("opened_on").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      columns: [t.companyId, t.institutionId],
      foreignColumns: [companies.id, companies.institutionId],
    }).onDelete("cascade"),
    // Alerts only show the last four digits, so two accounts that share them could not be told apart.
    unique("account_digits").on(t.institutionId, t.bank, t.last4),
    index("account_company").on(t.companyId),
    check("four_digits", sql`${t.last4} ~ '^[0-9]{4}$'`),
  ],
);

/* ---- Signing in ---- */
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  institutionId: uuid("institution_id")
    .notNull()
    .references(() => institutions.id, { onDelete: "cascade" }),
  role: role("role").notNull(),
  disabledAt: at("disabled_at"),
  /** They were given a password by somebody else, and must choose their own before they can go on. */
  mustChange: boolean("must_change").notNull().default(false),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});
/** Which companies an analyst may see. Leads see every company in their institution. */
export const userCompanies = pgTable(
  "user_companies",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.companyId] })],
);
export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: at("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});
export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: at("access_token_expires_at"),
  refreshTokenExpiresAt: at("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});
export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: at("expires_at").notNull(),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});
/** Sign-in attempts and other limited actions. In the database, so the limit holds wherever the app runs. */
export const attempts = pgTable(
  "attempts",
  { id: id(), key: text("key").notNull(), at: at("at").notNull().defaultNow() },
  (t) => [index("attempt_key").on(t.key, t.at)],
);

/* ---- Emails and what came out of them ---- */
export const imports = pgTable(
  "imports",
  {
    id: id(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    format: text("format", { enum: ["mbox", "csv", "eml", "table", "pasted", "mailbox"] }).notNull(),
    bytes: integer("bytes").notNull(),
    importedBy: text("imported_by").references(() => user.id, { onDelete: "set null" }),
    importedAt: at("imported_at").notNull().defaultNow(),
  },
  (t) => [index("import_time").on(t.institutionId, t.importedAt)],
);

export const emails = pgTable(
  "emails",
  {
    id: id(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    importId: uuid("import_id")
      .notNull()
      .references(() => imports.id, { onDelete: "cascade" }),
    /** A hash of who, when, what and the text. The same email in another file has the same one. */
    fingerprint: text("fingerprint").notNull(),
    messageId: text("message_id"),
    sender: text("sender").notNull(),
    recipient: text("recipient"),
    subject: text("subject").notNull(),
    sentAt: at("sent_at"),
    html: boolean("html").notNull(),
    /** Exactly what was sent, never changed. */
    body: text("body").notNull(),
    /**
     * For a row from a table of transactions: its place in the table, oldest first. Only the code that opens tables
     * sets it, so an email can never pass for one.
     */
    row: integer("row"),
    forwardedBy: text("forwarded_by"),
    /** It came from a connected mailbox, whose own server could not confirm who sent it. */
    unproven: boolean("unproven").notNull().default(false),
    result: emailResult("result").notNull(),
    reason: holdReason("reason"),
    why: text("why"),
    /** What the email said, as far as it could be read. */
    parts: jsonb("parts").$type<StoredParts>().notNull(),
    transactionId: uuid("transaction_id"),
    /** Who decided what a held email was, and why. */
    settledBy: text("settled_by").references(() => user.id, { onDelete: "set null" }),
    settledAt: at("settled_at"),
    settledWhy: text("settled_why"),
  },
  (t) => [
    uniqueIndex("email_once").on(t.institutionId, t.fingerprint),
    index("email_result_idx").on(t.institutionId, t.result),
    index("email_transaction").on(t.transactionId),
  ],
);

/** One line for every entry in an imported file, so the lines always add up to the file. */
export const importLines = pgTable(
  "import_lines",
  {
    importId: uuid("import_id")
      .notNull()
      .references(() => imports.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    result: lineResult("result").notNull(),
    emailId: uuid("email_id").references(() => emails.id, { onDelete: "cascade" }),
    why: text("why"),
  },
  (t) => [primaryKey({ columns: [t.importId, t.position] })],
);

export const transactions = pgTable(
  "transactions",
  {
    id: id(),
    institutionId: uuid("institution_id").notNull(),
    companyId: uuid("company_id").notNull(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    kind: direction("kind").notNull(),
    amount: kobo("amount").notNull(),
    occurredAt: at("occurred_at").notNull(),
    reference: text("reference").notNull(),
    /** The number at the end of the reference. Puts transactions from the same minute in order. */
    refOrder: kobo("ref_order"),
    about: text("about"),
    party: text("party"),
    /** The balance the bank printed. Never used in our own sums. */
    reported: kobo("reported"),
    /** The email this is based on: the bank's own one when there is a choice. */
    emailId: uuid("email_id")
      .notNull()
      .references(() => emails.id),
    /** Set when a person filled in or corrected something the email did not make clear. */
    enteredBy: text("entered_by").references(() => user.id, { onDelete: "set null" }),
    enteredWhy: text("entered_why"),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      columns: [t.companyId, t.institutionId],
      foreignColumns: [companies.id, companies.institutionId],
    }).onDelete("cascade"),
    // The rule that makes double counting impossible, whatever the code above it does.
    unique("transaction_once").on(t.accountId, t.reference),
    index("transaction_time").on(t.companyId, t.occurredAt),
    check("amount_above_zero", sql`${t.amount} > 0`),
  ],
);

/** Payments the bank refused. In a table of their own, so no sum of transactions can ever include one. */
export const failedPayments = pgTable(
  "failed_payments",
  {
    id: id(),
    institutionId: uuid("institution_id").notNull(),
    companyId: uuid("company_id").notNull(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    kind: direction("kind").notNull(),
    amount: kobo("amount").notNull(),
    occurredAt: at("occurred_at").notNull(),
    reference: text("reference").notNull(),
    about: text("about"),
    party: text("party"),
    why: text("why").notNull(),
    emailId: uuid("email_id")
      .notNull()
      .references(() => emails.id),
  },
  (t) => [
    foreignKey({
      columns: [t.companyId, t.institutionId],
      foreignColumns: [companies.id, companies.institutionId],
    }).onDelete("cascade"),
    unique("failed_once").on(t.accountId, t.reference),
  ],
);

/* ---- Alerts and notes ---- */
export const alerts = pgTable(
  "alerts",
  {
    id: id(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    /** The same event always has the same key, so importing again updates an alert and never adds a second one. */
    key: text("key").notNull(),
    rule: text("rule").notNull(),
    severity: severity("severity").notNull(),
    title: text("title").notNull(),
    why: text("why").notNull(),
    facts: jsonb("facts").$type<AlertFacts>().notNull(),
    startedAt: at("started_at").notNull(),
    endedAt: at("ended_at").notNull(),
    /** Still true as of the latest transaction. */
    ongoing: boolean("ongoing").notNull(),
    status: alertStatus("status").notNull().default("open"),
    /** Set when new emails or new limits mean it no longer applies. */
    withdrawnAt: at("withdrawn_at"),
    createdAt: at("created_at").notNull().defaultNow(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [unique("alert_once").on(t.companyId, t.key), index("alert_status_idx").on(t.companyId, t.status)],
);
export const alertTransactions = pgTable(
  "alert_transactions",
  {
    alertId: uuid("alert_id")
      .notNull()
      .references(() => alerts.id, { onDelete: "cascade" }),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.alertId, t.transactionId] }), index("alert_by_transaction").on(t.transactionId)],
);
/** Notes and planned actions, on a company or on one of its alerts. */
export const notes = pgTable(
  "notes",
  {
    id: id(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    alertId: uuid("alert_id").references(() => alerts.id, { onDelete: "cascade" }),
    kind: noteKind("kind").notNull().default("note"),
    body: text("body").notNull(),
    dueOn: date("due_on"),
    doneAt: at("done_at"),
    authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [index("note_company").on(t.companyId, t.createdAt), index("note_alert").on(t.alertId)],
);

/* ---- AI ---- */
export const insights = pgTable(
  "insights",
  {
    id: id(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    /** Empty for the whole portfolio. */
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "cascade" }),
    content: jsonb("content").$type<Insight>().notNull(),
    model: text("model").notNull(),
    /** A hash of the figures it was written from. When they change, it is out of date. */
    factsHash: text("facts_hash").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [index("insight_latest").on(t.institutionId, t.companyId, t.createdAt)],
);
/** Reports written by AI. Each is kept as it was, so the one from last month still says what it said last month. */
export const reports = pgTable(
  "reports",
  {
    id: id(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    /** Empty for the whole portfolio. */
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "cascade" }),
    /** Every company in it. Only someone who may see all of them can open it, and it goes when one of them does. */
    scope: jsonb("scope").$type<string[]>().notNull(),
    content: jsonb("content").$type<Report>().notNull(),
    /** What AI wrote, by itself. It is used again when only a note or an alert has changed, so nothing is paid twice. */
    words: jsonb("words").$type<Words>().notNull(),
    model: text("model").notNull(),
    /** A hash of the figures AI wrote about. */ factsHash: text("facts_hash").notNull(),
    /** A hash of all that is in the report. When it changes, a newer report can be written. */
    wholeHash: text("whole_hash").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [index("report_latest").on(t.institutionId, t.companyId, t.createdAt)],
);
export const questions = pgTable(
  "questions",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    answer: text("answer").notNull(),
    /** The transactions the answer rests on. */
    refs: jsonb("refs").$type<{ id: string; reference: string }[]>().notNull(),
    /** What was looked up to answer it, each with a link to the same transactions. */
    steps: jsonb("steps").$type<Step[]>().notNull(),
    /** The companies it may be about. It is shown again only while the person can still see all of them. */
    scope: jsonb("scope").$type<string[]>().notNull(),
    /** Statements taken out because the records did not bear them out. */
    removed: integer("removed").notNull(),
    model: text("model"),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [index("question_user").on(t.userId, t.createdAt)],
);
/** What each request to AI really cost, in millionths of a dollar. */
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: id(),
    institutionId: uuid("institution_id").references(() => institutions.id, { onDelete: "set null" }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    purpose: text("purpose").notNull(),
    model: text("model").notNull(),
    microUsd: integer("micro_usd").notNull(),
    tokensIn: integer("tokens_in").notNull(),
    tokensOut: integer("tokens_out").notNull(),
    ok: boolean("ok").notNull(),
    at: at("at").notNull().defaultNow(),
  },
  (t) => [index("ai_usage_time").on(t.at)],
);

/** Who did what, in words. */
export const activity = pgTable(
  "activity",
  {
    id: id(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "cascade" }),
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    summary: text("summary").notNull(),
    at: at("at").notNull().defaultNow(),
  },
  (t) => [index("activity_time").on(t.institutionId, t.at)],
);
