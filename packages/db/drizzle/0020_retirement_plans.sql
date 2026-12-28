CREATE TABLE "retirement_plans" (
	"tenant_id" text PRIMARY KEY NOT NULL,
	"retirement_year" integer NOT NULL,
	"last_year" integer NOT NULL,
	"currency" char(3) NOT NULL,
	"yearly_spending" numeric(28, 10) NOT NULL,
	"yearly_income" numeric(28, 10) NOT NULL,
	"monthly_saving" numeric(28, 10) NOT NULL,
	"annual_return" numeric(28, 10) NOT NULL,
	"annual_volatility" numeric(28, 10) NOT NULL,
	"inflation" numeric(28, 10) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "retirement_plans_years_check" CHECK ("retirement_plans"."retirement_year" between 1900 and 2200 and "retirement_plans"."last_year" >= "retirement_plans"."retirement_year" and "retirement_plans"."last_year" <= 2300),
	CONSTRAINT "retirement_plans_amounts_check" CHECK ("retirement_plans"."yearly_spending" > 0 and "retirement_plans"."yearly_income" >= 0 and "retirement_plans"."monthly_saving" >= 0),
	CONSTRAINT "retirement_plans_rates_check" CHECK ("retirement_plans"."annual_return" > -1 and "retirement_plans"."annual_return" < 1 and "retirement_plans"."annual_volatility" >= 0 and "retirement_plans"."annual_volatility" < 1 and "retirement_plans"."inflation" > -1 and "retirement_plans"."inflation" < 1),
	CONSTRAINT "retirement_plans_currency_check" CHECK ("retirement_plans"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "retirement_plans" ADD CONSTRAINT "retirement_plans_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;