CREATE TABLE "banks" (
	"institution_id" uuid NOT NULL,
	"domain" text NOT NULL,
	"bank" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "banks_institution_id_domain_pk" PRIMARY KEY("institution_id","domain")
);
--> statement-breakpoint
ALTER TABLE "institutions" ADD COLUMN "owner_id" text;--> statement-breakpoint
ALTER TABLE "institutions" ADD COLUMN "listed" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "banks" ADD CONSTRAINT "banks_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions" ADD CONSTRAINT "institutions_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;