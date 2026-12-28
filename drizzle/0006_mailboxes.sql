CREATE TABLE "mailboxes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institution_id" uuid NOT NULL,
	"address" text NOT NULL,
	"host" text NOT NULL,
	"secret" text NOT NULL,
	"folder" text NOT NULL,
	"folder_name" text NOT NULL,
	"everyone" boolean NOT NULL,
	"senders" jsonb NOT NULL,
	"domains" jsonb NOT NULL,
	"skip" jsonb NOT NULL,
	"loose" jsonb NOT NULL,
	"since" date NOT NULL,
	"validity" bigint,
	"last_seen" bigint DEFAULT 0 NOT NULL,
	"taken" integer DEFAULT 0 NOT NULL,
	"checked_at" timestamp with time zone,
	"new_at" timestamp with time zone,
	"paused_at" timestamp with time zone,
	"trouble" text,
	"trouble_at" timestamp with time zone,
	"stopped" boolean DEFAULT false NOT NULL,
	"busy_until" timestamp with time zone,
	"connected_by" text,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mailbox_once" UNIQUE("institution_id","address","folder")
);
--> statement-breakpoint
ALTER TABLE "emails" ADD COLUMN "unproven" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "mailboxes" ADD CONSTRAINT "mailboxes_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mailboxes" ADD CONSTRAINT "mailboxes_connected_by_user_id_fk" FOREIGN KEY ("connected_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mailbox_checked" ON "mailboxes" USING btree ("checked_at");