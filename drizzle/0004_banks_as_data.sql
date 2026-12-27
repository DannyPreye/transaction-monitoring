ALTER TABLE "banks" ADD COLUMN "no_refs" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "emails" ADD COLUMN "row" integer;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "must_change" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "institutions" DROP COLUMN "practice";--> statement-breakpoint
-- Some banks used to be part of the code, under ids with a hyphen in them. They become rows, like any other bank: named
-- after the id, with the addresses that their emails came from.
INSERT INTO "banks" ("institution_id", "domain", "bank")
SELECT DISTINCT "institution_id", lower(substring("sender" from '@([A-Za-z0-9.-]+)')), initcap(replace("parts"->>'bank', '-', ' '))
FROM "emails"
WHERE "parts"->>'bank' ~ '^bank-[a-z]$' AND "forwarded_by" IS NULL AND "sender" ~ '@[A-Za-z0-9.-]+'
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "banks" SET "bank" = initcap(replace("bank", '-', ' ')) WHERE "bank" ~ '^bank-[a-z]$';--> statement-breakpoint
UPDATE "accounts" SET "bank" = initcap(replace("bank", '-', ' ')) WHERE "bank" ~ '^bank-[a-z]$';--> statement-breakpoint
UPDATE "emails" SET "parts" = jsonb_set("parts", '{bank}', to_jsonb(initcap(replace("parts"->>'bank', '-', ' ')))) WHERE "parts"->>'bank' ~ '^bank-[a-z]$';
