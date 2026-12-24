CREATE TABLE "depositor_exclusions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"household_member_id" uuid NOT NULL,
	"institution_id" uuid NOT NULL,
	"exclusion" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "depositor_exclusions_member_institution_exclusion_unique" UNIQUE("household_member_id","institution_id","exclusion"),
	CONSTRAINT "depositor_exclusions_exclusion_check" CHECK ("depositor_exclusions"."exclusion" in ('managers_and_directors', 'related_parties', 'controlling_shareholders', 'simulated_or_fraudulent'))
);
--> statement-breakpoint
ALTER TABLE "account_owners" ALTER COLUMN "household_member_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "account_owners" ADD COLUMN "external_name" text;--> statement-breakpoint
ALTER TABLE "positions" ADD COLUMN "deposit_purpose" text;--> statement-breakpoint
ALTER TABLE "depositor_exclusions" ADD CONSTRAINT "depositor_exclusions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "depositor_exclusions" ADD CONSTRAINT "depositor_exclusions_household_member_id_household_members_id_fk" FOREIGN KEY ("household_member_id") REFERENCES "public"."household_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "depositor_exclusions" ADD CONSTRAINT "depositor_exclusions_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "depositor_exclusions_tenant_id_institution_id_idx" ON "depositor_exclusions" USING btree ("tenant_id","institution_id");--> statement-breakpoint
ALTER TABLE "account_owners" ADD CONSTRAINT "account_owners_account_id_external_name_unique" UNIQUE("account_id","external_name");--> statement-breakpoint
ALTER TABLE "account_owners" ADD CONSTRAINT "account_owners_owner_check" CHECK (("account_owners"."household_member_id" is null) <> ("account_owners"."external_name" is null) and ("account_owners"."external_name" is null or btrim("account_owners"."external_name") <> ''));--> statement-breakpoint
ALTER TABLE "positions" ADD CONSTRAINT "positions_deposit_purpose_check" CHECK ("positions"."deposit_purpose" in ('foreign_trade_guarantee', 'judicial_deposit'));