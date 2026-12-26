CREATE TABLE "prices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"origin" text NOT NULL,
	"tenant_id" text,
	"source" text NOT NULL,
	"symbol" text,
	"instrument_id" uuid,
	"price_date" date NOT NULL,
	"price" numeric(28, 10) NOT NULL,
	"currency" char(3) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prices_instrument_id_price_date_unique" UNIQUE("instrument_id","price_date"),
	CONSTRAINT "prices_source_symbol_currency_price_date_unique" UNIQUE("source","symbol","currency","price_date"),
	CONSTRAINT "prices_origin_check" CHECK ("prices"."origin" in ('provider', 'manual')),
	CONSTRAINT "prices_origin_tenant_check" CHECK (("prices"."origin" = 'provider' and "prices"."tenant_id" is null and "prices"."instrument_id" is null and "prices"."symbol" is not null and "prices"."source" <> 'manual') or ("prices"."origin" = 'manual' and "prices"."tenant_id" is not null and "prices"."instrument_id" is not null and "prices"."symbol" is null and "prices"."source" = 'manual')),
	CONSTRAINT "prices_price_check" CHECK ("prices"."price" >= 0),
	CONSTRAINT "prices_currency_check" CHECK ("prices"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "activities" DROP CONSTRAINT "activities_type_check";--> statement-breakpoint
ALTER TABLE "holdings_snapshots" ALTER COLUMN "principal_amount" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "instruments" ADD COLUMN "symbol" text;--> statement-breakpoint
ALTER TABLE "instruments" ADD COLUMN "country_code" char(2);--> statement-breakpoint
ALTER TABLE "prices" ADD CONSTRAINT "prices_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prices" ADD CONSTRAINT "prices_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prices_tenant_id_idx" ON "prices" USING btree ("tenant_id");--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_quantity_check" CHECK ("activities"."type" not in ('buy', 'sell', 'split') or ("activities"."quantity" is not null and "activities"."quantity" > 0));--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_split_amount_check" CHECK ("activities"."type" <> 'split' or "activities"."amount" = 0);--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_type_check" CHECK ("activities"."type" in ('deposit', 'withdrawal', 'buy', 'sell', 'split', 'interest', 'dividend', 'fee', 'tax_withholding', 'transfer_in', 'transfer_out', 'redemption', 'insurance_payout', 'claim_recovery', 'write_down'));--> statement-breakpoint
ALTER TABLE "holdings_snapshots" ADD CONSTRAINT "holdings_snapshots_quantity_check" CHECK (("holdings_snapshots"."quantity" is null or "holdings_snapshots"."quantity" >= 0) and ("holdings_snapshots"."principal_amount" is not null or "holdings_snapshots"."quantity" is not null));--> statement-breakpoint
ALTER TABLE "instruments" ADD CONSTRAINT "instruments_symbol_check" CHECK ("instruments"."symbol" is null or btrim("instruments"."symbol") <> '');--> statement-breakpoint
ALTER TABLE "instruments" ADD CONSTRAINT "instruments_country_code_check" CHECK ("instruments"."country_code" is null or "instruments"."country_code" ~ '^[A-Z]{2}$');