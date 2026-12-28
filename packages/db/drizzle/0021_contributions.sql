CREATE TABLE "contributions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"account_id" uuid NOT NULL,
	"household_member_id" uuid NOT NULL,
	"contributed_on" date NOT NULL,
	"limit_year" integer NOT NULL,
	"amount" numeric(28, 10) NOT NULL,
	"currency" char(3) NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contributions_amount_check" CHECK ("contributions"."amount" > 0),
	CONSTRAINT "contributions_limit_year_check" CHECK ("contributions"."limit_year" between extract(year from "contributions"."contributed_on") - 1 and extract(year from "contributions"."contributed_on")),
	CONSTRAINT "contributions_currency_check" CHECK ("contributions"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "plan_type" text;--> statement-breakpoint
ALTER TABLE "household_members" ADD COLUMN "birth_year" integer;--> statement-breakpoint
ALTER TABLE "contributions" ADD CONSTRAINT "contributions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contributions" ADD CONSTRAINT "contributions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contributions" ADD CONSTRAINT "contributions_household_member_id_household_members_id_fk" FOREIGN KEY ("household_member_id") REFERENCES "public"."household_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contributions_tenant_id_limit_year_idx" ON "contributions" USING btree ("tenant_id","limit_year");--> statement-breakpoint
CREATE INDEX "contributions_account_id_idx" ON "contributions" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "contributions_household_member_id_idx" ON "contributions" USING btree ("household_member_id");--> statement-breakpoint
ALTER TABLE "household_members" ADD CONSTRAINT "household_members_birth_year_check" CHECK ("household_members"."birth_year" between 1900 and 2200);