CREATE TABLE "resolution_payout_stages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text,
	"resolution_event_id" uuid NOT NULL,
	"payable_on" date NOT NULL,
	"cumulative_ceiling" numeric(28, 10) NOT NULL,
	"currency" char(3) NOT NULL,
	"maximum_balance" numeric(28, 10),
	"debt_treatment" text DEFAULT 'ignored' NOT NULL,
	"source" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resolution_payout_stages_currency_check" CHECK ("resolution_payout_stages"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "resolution_payout_stages_debt_treatment_check" CHECK ("resolution_payout_stages"."debt_treatment" in ('ignored', 'overdue_deducted', 'debtors_excluded')),
	CONSTRAINT "resolution_payout_stages_amounts_check" CHECK ("resolution_payout_stages"."cumulative_ceiling" > 0 and ("resolution_payout_stages"."maximum_balance" is null or "resolution_payout_stages"."maximum_balance" > 0))
);
--> statement-breakpoint
ALTER TABLE "resolution_payout_stages" ADD CONSTRAINT "resolution_payout_stages_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolution_payout_stages" ADD CONSTRAINT "resolution_payout_stages_resolution_event_id_resolution_events_id_fk" FOREIGN KEY ("resolution_event_id") REFERENCES "public"."resolution_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "resolution_payout_stages_resolution_event_id_payable_on_idx" ON "resolution_payout_stages" USING btree ("resolution_event_id","payable_on");--> statement-breakpoint
CREATE INDEX "resolution_payout_stages_tenant_id_idx" ON "resolution_payout_stages" USING btree ("tenant_id");