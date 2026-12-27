ALTER TABLE "questions" ADD COLUMN "steps" jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "scope" jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "removed" integer NOT NULL;