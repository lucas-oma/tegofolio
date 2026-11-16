CREATE TABLE "insurance_scheme_overrides" (
	"id" uuid PRIMARY KEY NOT NULL,
	"scheme_id" text NOT NULL,
	"override_key" text NOT NULL,
	"type" text NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"rules" jsonb NOT NULL,
	"rules_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "insurance_scheme_overrides_scheme_id_override_key_unique" UNIQUE("scheme_id","override_key"),
	CONSTRAINT "insurance_scheme_overrides_type_check" CHECK ("insurance_scheme_overrides"."type" in ('full_coverage', 'cap_override')),
	CONSTRAINT "insurance_scheme_overrides_effective_range_check" CHECK ("insurance_scheme_overrides"."effective_to" is null or "insurance_scheme_overrides"."effective_to" >= "insurance_scheme_overrides"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "insurance_scheme_versions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"scheme_id" text NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"rules" jsonb NOT NULL,
	"rules_hash" text NOT NULL,
	"pack_version" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "insurance_scheme_versions_scheme_id_effective_from_unique" UNIQUE("scheme_id","effective_from"),
	CONSTRAINT "insurance_scheme_versions_effective_range_check" CHECK ("insurance_scheme_versions"."effective_to" is null or "insurance_scheme_versions"."effective_to" >= "insurance_scheme_versions"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "insurance_schemes" (
	"id" text PRIMARY KEY NOT NULL,
	"jurisdiction_code" text NOT NULL,
	"name" text NOT NULL,
	"law" text NOT NULL,
	"administrator" text NOT NULL,
	"source" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "insurance_schemes_id_check" CHECK ("insurance_schemes"."id" ~ '^[A-Z]{2}-[A-Z0-9]+$')
);
--> statement-breakpoint
CREATE TABLE "jurisdictions" (
	"code" text PRIMARY KEY NOT NULL,
	"currency" char(3) NOT NULL,
	"default_locale" text NOT NULL,
	"pack_version" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jurisdictions_code_check" CHECK ("jurisdictions"."code" ~ '^[a-z]{2}$'),
	CONSTRAINT "jurisdictions_currency_check" CHECK ("jurisdictions"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "jurisdictions_status_check" CHECK ("jurisdictions"."status" in ('draft', 'beta', 'stable'))
);
--> statement-breakpoint
CREATE TABLE "parameter_values" (
	"id" uuid PRIMARY KEY NOT NULL,
	"series_id" text NOT NULL,
	"jurisdiction_code" text NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"amount" numeric(28, 10) NOT NULL,
	"currency" char(3) NOT NULL,
	"source" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "parameter_values_series_id_effective_from_unique" UNIQUE("series_id","effective_from"),
	CONSTRAINT "parameter_values_currency_check" CHECK ("parameter_values"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "parameter_values_effective_range_check" CHECK ("parameter_values"."effective_to" is null or "parameter_values"."effective_to" >= "parameter_values"."effective_from")
);
--> statement-breakpoint
ALTER TABLE "insurance_scheme_overrides" ADD CONSTRAINT "insurance_scheme_overrides_scheme_id_insurance_schemes_id_fk" FOREIGN KEY ("scheme_id") REFERENCES "public"."insurance_schemes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_scheme_versions" ADD CONSTRAINT "insurance_scheme_versions_scheme_id_insurance_schemes_id_fk" FOREIGN KEY ("scheme_id") REFERENCES "public"."insurance_schemes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_schemes" ADD CONSTRAINT "insurance_schemes_jurisdiction_code_jurisdictions_code_fk" FOREIGN KEY ("jurisdiction_code") REFERENCES "public"."jurisdictions"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parameter_values" ADD CONSTRAINT "parameter_values_jurisdiction_code_jurisdictions_code_fk" FOREIGN KEY ("jurisdiction_code") REFERENCES "public"."jurisdictions"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "insurance_schemes_jurisdiction_code_idx" ON "insurance_schemes" USING btree ("jurisdiction_code");--> statement-breakpoint
CREATE INDEX "parameter_values_jurisdiction_code_idx" ON "parameter_values" USING btree ("jurisdiction_code");