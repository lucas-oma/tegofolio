CREATE TABLE "household_scheme_assignments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"household_scheme_id" uuid NOT NULL,
	"institution_id" uuid,
	"account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "household_scheme_assignments_scheme_institution_unique" UNIQUE("household_scheme_id","institution_id"),
	CONSTRAINT "household_scheme_assignments_scheme_account_unique" UNIQUE("household_scheme_id","account_id"),
	CONSTRAINT "household_scheme_assignments_target_check" CHECK (("household_scheme_assignments"."institution_id" is null) <> ("household_scheme_assignments"."account_id" is null))
);
--> statement-breakpoint
CREATE TABLE "household_schemes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"name" text NOT NULL,
	"guarantor_name" text,
	"guarantor_institution_id" uuid,
	"currency" char(3) NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"rules" jsonb NOT NULL,
	"rules_hash" text NOT NULL,
	"source" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "household_schemes_name_check" CHECK (btrim("household_schemes"."name") <> ''),
	CONSTRAINT "household_schemes_guarantor_check" CHECK ("household_schemes"."guarantor_name" is null or ("household_schemes"."guarantor_institution_id" is null and btrim("household_schemes"."guarantor_name") <> '')),
	CONSTRAINT "household_schemes_currency_check" CHECK ("household_schemes"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "household_schemes_effective_range_check" CHECK ("household_schemes"."effective_to" is null or "household_schemes"."effective_to" >= "household_schemes"."effective_from")
);
--> statement-breakpoint
ALTER TABLE "household_scheme_assignments" ADD CONSTRAINT "household_scheme_assignments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_scheme_assignments" ADD CONSTRAINT "household_scheme_assignments_household_scheme_id_household_schemes_id_fk" FOREIGN KEY ("household_scheme_id") REFERENCES "public"."household_schemes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_scheme_assignments" ADD CONSTRAINT "household_scheme_assignments_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_scheme_assignments" ADD CONSTRAINT "household_scheme_assignments_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_schemes" ADD CONSTRAINT "household_schemes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_schemes" ADD CONSTRAINT "household_schemes_guarantor_institution_id_institutions_id_fk" FOREIGN KEY ("guarantor_institution_id") REFERENCES "public"."institutions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_schemes" ADD CONSTRAINT "household_schemes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "household_scheme_assignments_tenant_id_idx" ON "household_scheme_assignments" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "household_schemes_tenant_id_idx" ON "household_schemes" USING btree ("tenant_id");