CREATE TABLE "alert_settings" (
	"tenant_id" text PRIMARY KEY NOT NULL,
	"concentration_threshold" numeric(28, 10) DEFAULT '0.5',
	"subordinated_threshold" numeric(28, 10) DEFAULT '0.1',
	"evaluated_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alert_settings_concentration_threshold_check" CHECK ("alert_settings"."concentration_threshold" > 0 and "alert_settings"."concentration_threshold" <= 1),
	CONSTRAINT "alert_settings_subordinated_threshold_check" CHECK ("alert_settings"."subordinated_threshold" > 0 and "alert_settings"."subordinated_threshold" <= 1)
);
--> statement-breakpoint
CREATE TABLE "alerts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"rule" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"institution_id" uuid,
	"household_member_id" uuid,
	"position_id" uuid,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"opened_on" date NOT NULL,
	"resolved_on" date,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alerts_rule_check" CHECK ("alerts"."rule" in ('over_cap', 'no_coverage', 'institution_concentration', 'subordinated_debt', 'institution_status', 'institution_status_corrected', 'missed_payment')),
	CONSTRAINT "alerts_resolved_on_check" CHECK ("alerts"."resolved_on" is null or "alerts"."resolved_on" >= "alerts"."opened_on")
);
--> statement-breakpoint
ALTER TABLE "alert_settings" ADD CONSTRAINT "alert_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_household_member_id_household_members_id_fk" FOREIGN KEY ("household_member_id") REFERENCES "public"."household_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_position_id_positions_id_fk" FOREIGN KEY ("position_id") REFERENCES "public"."positions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "alerts_tenant_id_dedupe_key_open_unique" ON "alerts" USING btree ("tenant_id","dedupe_key") WHERE "alerts"."resolved_on" is null;--> statement-breakpoint
CREATE INDEX "alerts_tenant_id_resolved_on_idx" ON "alerts" USING btree ("tenant_id","resolved_on");