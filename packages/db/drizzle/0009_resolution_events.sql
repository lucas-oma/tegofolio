CREATE TABLE "resolution_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text,
	"status_event_id" uuid NOT NULL,
	"acquirer_institution_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resolution_events_status_event_id_unique" UNIQUE("status_event_id")
);
--> statement-breakpoint
CREATE TABLE "resolution_exchange_rates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text,
	"resolution_event_id" uuid NOT NULL,
	"base" char(3) NOT NULL,
	"quote" char(3) NOT NULL,
	"rate" numeric(28, 10) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resolution_exchange_rates_event_base_quote_unique" UNIQUE("resolution_event_id","base","quote"),
	CONSTRAINT "resolution_exchange_rates_base_check" CHECK ("resolution_exchange_rates"."base" ~ '^[A-Z]{3}$'),
	CONSTRAINT "resolution_exchange_rates_quote_check" CHECK ("resolution_exchange_rates"."quote" ~ '^[A-Z]{3}$'),
	CONSTRAINT "resolution_exchange_rates_rate_check" CHECK ("resolution_exchange_rates"."rate" > 0),
	CONSTRAINT "resolution_exchange_rates_distinct_currencies_check" CHECK ("resolution_exchange_rates"."base" <> "resolution_exchange_rates"."quote")
);
--> statement-breakpoint
ALTER TABLE "resolution_events" ADD CONSTRAINT "resolution_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolution_events" ADD CONSTRAINT "resolution_events_status_event_id_institution_status_events_id_fk" FOREIGN KEY ("status_event_id") REFERENCES "public"."institution_status_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolution_events" ADD CONSTRAINT "resolution_events_acquirer_institution_id_institutions_id_fk" FOREIGN KEY ("acquirer_institution_id") REFERENCES "public"."institutions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolution_exchange_rates" ADD CONSTRAINT "resolution_exchange_rates_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolution_exchange_rates" ADD CONSTRAINT "resolution_exchange_rates_resolution_event_id_resolution_events_id_fk" FOREIGN KEY ("resolution_event_id") REFERENCES "public"."resolution_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "resolution_events_tenant_id_idx" ON "resolution_events" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "resolution_exchange_rates_tenant_id_idx" ON "resolution_exchange_rates" USING btree ("tenant_id");--> statement-breakpoint
-- Failures already marked as a status get their (empty) details row.
INSERT INTO "resolution_events" ("id", "tenant_id", "status_event_id")
SELECT gen_random_uuid(), "tenant_id", "id" FROM "institution_status_events" WHERE "status" = 'in_resolution';
