CREATE TABLE "account_owners" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"account_id" uuid NOT NULL,
	"household_member_id" uuid NOT NULL,
	"share_type" text DEFAULT 'equal' NOT NULL,
	"share_value" numeric(28, 10),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_owners_account_id_household_member_id_unique" UNIQUE("account_id","household_member_id"),
	CONSTRAINT "account_owners_share_type_check" CHECK ("account_owners"."share_type" in ('equal', 'percent', 'amount')),
	CONSTRAINT "account_owners_share_value_check" CHECK (("account_owners"."share_type" = 'equal' and "account_owners"."share_value" is null) or ("account_owners"."share_type" = 'percent' and "account_owners"."share_value" > 0 and "account_owners"."share_value" <= 100) or ("account_owners"."share_type" = 'amount' and "account_owners"."share_value" > 0))
);
--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"institution_id" uuid,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"tracking_mode" text DEFAULT 'holdings' NOT NULL,
	"ownership_category" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "accounts_kind_check" CHECK ("accounts"."kind" in ('bank', 'brokerage', 'exchange', 'wallet', 'cooperative', 'cash', 'other')),
	CONSTRAINT "accounts_tracking_mode_check" CHECK ("accounts"."tracking_mode" in ('holdings', 'transactions'))
);
--> statement-breakpoint
CREATE TABLE "activities" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"account_id" uuid NOT NULL,
	"position_id" uuid,
	"type" text NOT NULL,
	"activity_date" date NOT NULL,
	"quantity" numeric(28, 10),
	"amount" numeric(28, 10) NOT NULL,
	"currency" char(3) NOT NULL,
	"fee_amount" numeric(28, 10),
	"fx_rate_id" uuid,
	"expected_cashflow_id" uuid,
	"reverses_activity_id" uuid,
	"idempotency_key" text,
	"note" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activities_tenant_id_idempotency_key_unique" UNIQUE("tenant_id","idempotency_key"),
	CONSTRAINT "activities_reverses_activity_id_unique" UNIQUE("reverses_activity_id"),
	CONSTRAINT "activities_type_check" CHECK ("activities"."type" in ('deposit', 'withdrawal', 'buy', 'sell', 'interest', 'dividend', 'fee', 'tax_withholding', 'transfer_in', 'transfer_out', 'redemption', 'insurance_payout', 'claim_recovery', 'write_down')),
	CONSTRAINT "activities_currency_check" CHECK ("activities"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "activities_amount_check" CHECK ("activities"."amount" >= 0),
	CONSTRAINT "activities_fee_amount_check" CHECK ("activities"."fee_amount" is null or "activities"."fee_amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "expected_cashflows" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"position_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"unadjusted_date" date NOT NULL,
	"due_date" date NOT NULL,
	"amount" numeric(28, 10) NOT NULL,
	"currency" char(3) NOT NULL,
	"status" text DEFAULT 'expected' NOT NULL,
	"terms_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expected_cashflows_position_id_kind_unadjusted_date_unique" UNIQUE("position_id","kind","unadjusted_date"),
	CONSTRAINT "expected_cashflows_kind_check" CHECK ("expected_cashflows"."kind" in ('coupon', 'principal')),
	CONSTRAINT "expected_cashflows_status_check" CHECK ("expected_cashflows"."status" in ('expected', 'paid', 'partial', 'late', 'missed', 'cancelled')),
	CONSTRAINT "expected_cashflows_currency_check" CHECK ("expected_cashflows"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "expected_cashflows_amount_check" CHECK ("expected_cashflows"."amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "fx_rates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"origin" text NOT NULL,
	"tenant_id" text,
	"source" text NOT NULL,
	"base" char(3) NOT NULL,
	"quote" char(3) NOT NULL,
	"rate_date" date NOT NULL,
	"rate" numeric(28, 10) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fx_rates_tenant_id_source_base_quote_rate_date_unique" UNIQUE NULLS NOT DISTINCT("tenant_id","source","base","quote","rate_date"),
	CONSTRAINT "fx_rates_origin_check" CHECK ("fx_rates"."origin" in ('provider', 'manual')),
	CONSTRAINT "fx_rates_origin_tenant_check" CHECK (("fx_rates"."origin" = 'provider' and "fx_rates"."tenant_id" is null and "fx_rates"."source" <> 'manual') or ("fx_rates"."origin" = 'manual' and "fx_rates"."tenant_id" is not null and "fx_rates"."source" = 'manual')),
	CONSTRAINT "fx_rates_base_check" CHECK ("fx_rates"."base" ~ '^[A-Z]{3}$'),
	CONSTRAINT "fx_rates_quote_check" CHECK ("fx_rates"."quote" ~ '^[A-Z]{3}$'),
	CONSTRAINT "fx_rates_rate_check" CHECK ("fx_rates"."rate" > 0),
	CONSTRAINT "fx_rates_distinct_currencies_check" CHECK ("fx_rates"."base" <> "fx_rates"."quote")
);
--> statement-breakpoint
CREATE TABLE "holdings_snapshots" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"position_id" uuid NOT NULL,
	"as_of_date" date NOT NULL,
	"principal_amount" numeric(28, 10) NOT NULL,
	"accrued_interest_amount" numeric(28, 10),
	"currency" char(3) NOT NULL,
	"quantity" numeric(28, 10),
	"source" text DEFAULT 'manual' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "holdings_snapshots_position_id_as_of_date_unique" UNIQUE("position_id","as_of_date"),
	CONSTRAINT "holdings_snapshots_source_check" CHECK ("holdings_snapshots"."source" in ('manual', 'import')),
	CONSTRAINT "holdings_snapshots_currency_check" CHECK ("holdings_snapshots"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "holdings_snapshots_principal_amount_check" CHECK ("holdings_snapshots"."principal_amount" >= 0),
	CONSTRAINT "holdings_snapshots_accrued_interest_amount_check" CHECK ("holdings_snapshots"."accrued_interest_amount" is null or "holdings_snapshots"."accrued_interest_amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "household_members" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"display_name" text NOT NULL,
	"user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "household_members_tenant_id_user_id_unique" UNIQUE("tenant_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "institution_status_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"institution_id" uuid NOT NULL,
	"tenant_id" text,
	"status" text NOT NULL,
	"effective_date" date NOT NULL,
	"source" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"recorded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retracted_at" timestamp with time zone,
	"retracted_by" text,
	CONSTRAINT "institution_status_events_status_check" CHECK ("institution_status_events"."status" in ('active', 'under_regularization', 'intervened', 'in_resolution', 'in_liquidation', 'closed', 'merged')),
	CONSTRAINT "institution_status_events_retraction_check" CHECK ("institution_status_events"."retracted_by" is null or "institution_status_events"."retracted_at" is not null)
);
--> statement-breakpoint
CREATE TABLE "institutions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"origin" text NOT NULL,
	"tenant_id" text,
	"jurisdiction_code" text NOT NULL,
	"pack_key" text,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"regulator" text,
	"group_key" text,
	"status" text DEFAULT 'active' NOT NULL,
	"successor_institution_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "institutions_jurisdiction_code_pack_key_unique" UNIQUE("jurisdiction_code","pack_key"),
	CONSTRAINT "institutions_origin_check" CHECK ("institutions"."origin" in ('pack', 'user')),
	CONSTRAINT "institutions_origin_tenant_check" CHECK (("institutions"."origin" = 'pack' and "institutions"."tenant_id" is null and "institutions"."pack_key" is not null) or ("institutions"."origin" = 'user' and "institutions"."tenant_id" is not null and "institutions"."pack_key" is null)),
	CONSTRAINT "institutions_type_check" CHECK ("institutions"."type" in ('bank', 'state_owned_bank', 'finance_company', 'housing_savings_and_loan', 'savings_association', 'cooperative', 'broker', 'e_money_issuer', 'other')),
	CONSTRAINT "institutions_status_check" CHECK ("institutions"."status" in ('active', 'under_regularization', 'intervened', 'in_resolution', 'in_liquidation', 'closed', 'merged'))
);
--> statement-breakpoint
CREATE TABLE "instruments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"instrument_type" text NOT NULL,
	"alias_key" text,
	"alias_jurisdiction_code" text,
	"name" text NOT NULL,
	"currency" char(3) NOT NULL,
	"issuer_institution_id" uuid,
	"seniority" text,
	"valuation_mode" text NOT NULL,
	"terms" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"terms_version" integer DEFAULT 1 NOT NULL,
	"start_date" date,
	"maturity_date" date,
	"isin" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "instruments_instrument_type_check" CHECK ("instruments"."instrument_type" in ('time_deposit', 'savings_account', 'checking_account', 'cooperative_deposit', 'cash', 'bank_senior_bond', 'bank_subordinated_bond', 'corporate_bond', 'government_bond', 'zero_coupon_bond', 'investment_fund', 'stock', 'etf', 'crypto', 'real_estate', 'valuable', 'liability', 'claim')),
	CONSTRAINT "instruments_valuation_mode_check" CHECK ("instruments"."valuation_mode" in ('accrual', 'manual_price', 'market_price')),
	CONSTRAINT "instruments_seniority_check" CHECK ("instruments"."seniority" is null or "instruments"."seniority" in ('deposit', 'senior', 'subordinated', 'sovereign')),
	CONSTRAINT "instruments_alias_check" CHECK (("instruments"."alias_key" is null) = ("instruments"."alias_jurisdiction_code" is null)),
	CONSTRAINT "instruments_currency_check" CHECK ("instruments"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "instruments_maturity_date_check" CHECK ("instruments"."maturity_date" is null or "instruments"."maturity_date" >= "instruments"."start_date")
);
--> statement-breakpoint
CREATE TABLE "positions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"account_id" uuid NOT NULL,
	"instrument_id" uuid NOT NULL,
	"opened_on" date NOT NULL,
	"closed_on" date,
	"rollover_of_position_id" uuid,
	"transferred_from_position_id" uuid,
	"is_secondary_market_acquisition" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "positions_closed_on_check" CHECK ("positions"."closed_on" is null or "positions"."closed_on" >= "positions"."opened_on")
);
--> statement-breakpoint
ALTER TABLE "account_owners" ADD CONSTRAINT "account_owners_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_owners" ADD CONSTRAINT "account_owners_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_owners" ADD CONSTRAINT "account_owners_household_member_id_household_members_id_fk" FOREIGN KEY ("household_member_id") REFERENCES "public"."household_members"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_position_id_positions_id_fk" FOREIGN KEY ("position_id") REFERENCES "public"."positions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_fx_rate_id_fx_rates_id_fk" FOREIGN KEY ("fx_rate_id") REFERENCES "public"."fx_rates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_expected_cashflow_id_expected_cashflows_id_fk" FOREIGN KEY ("expected_cashflow_id") REFERENCES "public"."expected_cashflows"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_reverses_activity_id_activities_id_fk" FOREIGN KEY ("reverses_activity_id") REFERENCES "public"."activities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expected_cashflows" ADD CONSTRAINT "expected_cashflows_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expected_cashflows" ADD CONSTRAINT "expected_cashflows_position_id_positions_id_fk" FOREIGN KEY ("position_id") REFERENCES "public"."positions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fx_rates" ADD CONSTRAINT "fx_rates_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holdings_snapshots" ADD CONSTRAINT "holdings_snapshots_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holdings_snapshots" ADD CONSTRAINT "holdings_snapshots_position_id_positions_id_fk" FOREIGN KEY ("position_id") REFERENCES "public"."positions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_members" ADD CONSTRAINT "household_members_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_members" ADD CONSTRAINT "household_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institution_status_events" ADD CONSTRAINT "institution_status_events_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institution_status_events" ADD CONSTRAINT "institution_status_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institution_status_events" ADD CONSTRAINT "institution_status_events_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institution_status_events" ADD CONSTRAINT "institution_status_events_retracted_by_users_id_fk" FOREIGN KEY ("retracted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions" ADD CONSTRAINT "institutions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions" ADD CONSTRAINT "institutions_jurisdiction_code_jurisdictions_code_fk" FOREIGN KEY ("jurisdiction_code") REFERENCES "public"."jurisdictions"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "institutions" ADD CONSTRAINT "institutions_successor_institution_id_institutions_id_fk" FOREIGN KEY ("successor_institution_id") REFERENCES "public"."institutions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instruments" ADD CONSTRAINT "instruments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instruments" ADD CONSTRAINT "instruments_alias_jurisdiction_code_jurisdictions_code_fk" FOREIGN KEY ("alias_jurisdiction_code") REFERENCES "public"."jurisdictions"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instruments" ADD CONSTRAINT "instruments_issuer_institution_id_institutions_id_fk" FOREIGN KEY ("issuer_institution_id") REFERENCES "public"."institutions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "positions" ADD CONSTRAINT "positions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "positions" ADD CONSTRAINT "positions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "positions" ADD CONSTRAINT "positions_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "positions" ADD CONSTRAINT "positions_rollover_of_position_id_positions_id_fk" FOREIGN KEY ("rollover_of_position_id") REFERENCES "public"."positions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "positions" ADD CONSTRAINT "positions_transferred_from_position_id_positions_id_fk" FOREIGN KEY ("transferred_from_position_id") REFERENCES "public"."positions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_owners_tenant_id_idx" ON "account_owners" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "accounts_tenant_id_idx" ON "accounts" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "accounts_institution_id_idx" ON "accounts" USING btree ("institution_id");--> statement-breakpoint
CREATE INDEX "activities_tenant_id_account_id_activity_date_idx" ON "activities" USING btree ("tenant_id","account_id","activity_date");--> statement-breakpoint
CREATE INDEX "activities_position_id_idx" ON "activities" USING btree ("position_id");--> statement-breakpoint
CREATE INDEX "expected_cashflows_tenant_id_due_date_idx" ON "expected_cashflows" USING btree ("tenant_id","due_date");--> statement-breakpoint
CREATE INDEX "fx_rates_base_quote_rate_date_idx" ON "fx_rates" USING btree ("base","quote","rate_date");--> statement-breakpoint
CREATE INDEX "holdings_snapshots_tenant_id_idx" ON "holdings_snapshots" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "household_members_tenant_id_idx" ON "household_members" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "institution_status_events_institution_id_effective_date_idx" ON "institution_status_events" USING btree ("institution_id","effective_date");--> statement-breakpoint
CREATE INDEX "institution_status_events_tenant_id_idx" ON "institution_status_events" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "institutions_tenant_id_idx" ON "institutions" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "instruments_tenant_id_idx" ON "instruments" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "instruments_tenant_id_maturity_date_idx" ON "instruments" USING btree ("tenant_id","maturity_date");--> statement-breakpoint
CREATE INDEX "positions_tenant_id_account_id_idx" ON "positions" USING btree ("tenant_id","account_id");--> statement-breakpoint
CREATE INDEX "positions_instrument_id_idx" ON "positions" USING btree ("instrument_id");