CREATE TABLE "resolution_settlement_shares" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"settlement_id" uuid NOT NULL,
	"household_member_id" uuid NOT NULL,
	"currency" char(3) NOT NULL,
	"insured_amount" numeric(28, 10) NOT NULL,
	"netted_amount" numeric(28, 10) NOT NULL,
	"claim_amount" numeric(28, 10) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resolution_settlement_shares_settlement_member_currency_unique" UNIQUE("settlement_id","household_member_id","currency"),
	CONSTRAINT "resolution_settlement_shares_currency_check" CHECK ("resolution_settlement_shares"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "resolution_settlement_shares_amounts_check" CHECK ("resolution_settlement_shares"."insured_amount" >= 0 and "resolution_settlement_shares"."netted_amount" >= 0 and "resolution_settlement_shares"."claim_amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "resolution_settlements" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"institution_id" uuid NOT NULL,
	"resolution_date" date NOT NULL,
	"scheme_id" text,
	"rules_hash" text,
	"confirmed_by" text,
	"undone_at" timestamp with time zone,
	"undone_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resolution_settlements_rules_check" CHECK (("resolution_settlements"."scheme_id" is null) = ("resolution_settlements"."rules_hash" is null)),
	CONSTRAINT "resolution_settlements_undo_check" CHECK ("resolution_settlements"."undone_by" is null or "resolution_settlements"."undone_at" is not null)
);
--> statement-breakpoint
ALTER TABLE "positions" ADD COLUMN "closed_by_settlement_id" uuid;--> statement-breakpoint
ALTER TABLE "positions" ADD COLUMN "opened_by_settlement_id" uuid;--> statement-breakpoint
ALTER TABLE "resolution_settlement_shares" ADD CONSTRAINT "resolution_settlement_shares_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolution_settlement_shares" ADD CONSTRAINT "resolution_settlement_shares_settlement_id_resolution_settlements_id_fk" FOREIGN KEY ("settlement_id") REFERENCES "public"."resolution_settlements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolution_settlement_shares" ADD CONSTRAINT "resolution_settlement_shares_household_member_id_household_members_id_fk" FOREIGN KEY ("household_member_id") REFERENCES "public"."household_members"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolution_settlements" ADD CONSTRAINT "resolution_settlements_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolution_settlements" ADD CONSTRAINT "resolution_settlements_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolution_settlements" ADD CONSTRAINT "resolution_settlements_scheme_id_insurance_schemes_id_fk" FOREIGN KEY ("scheme_id") REFERENCES "public"."insurance_schemes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolution_settlements" ADD CONSTRAINT "resolution_settlements_confirmed_by_users_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolution_settlements" ADD CONSTRAINT "resolution_settlements_undone_by_users_id_fk" FOREIGN KEY ("undone_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "resolution_settlement_shares_tenant_id_idx" ON "resolution_settlement_shares" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "resolution_settlements_tenant_id_institution_id_active_unique" ON "resolution_settlements" USING btree ("tenant_id","institution_id") WHERE "resolution_settlements"."undone_at" is null;--> statement-breakpoint
ALTER TABLE "positions" ADD CONSTRAINT "positions_closed_by_settlement_id_resolution_settlements_id_fk" FOREIGN KEY ("closed_by_settlement_id") REFERENCES "public"."resolution_settlements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "positions" ADD CONSTRAINT "positions_opened_by_settlement_id_resolution_settlements_id_fk" FOREIGN KEY ("opened_by_settlement_id") REFERENCES "public"."resolution_settlements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "positions_closed_by_settlement_id_idx" ON "positions" USING btree ("closed_by_settlement_id");--> statement-breakpoint
CREATE INDEX "positions_opened_by_settlement_id_idx" ON "positions" USING btree ("opened_by_settlement_id");--> statement-breakpoint
ALTER TABLE "positions" ADD CONSTRAINT "positions_closed_by_settlement_check" CHECK ("positions"."closed_by_settlement_id" is null or "positions"."closed_on" is not null);