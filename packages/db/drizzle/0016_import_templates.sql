CREATE TABLE "import_templates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"mapping" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "import_templates_tenant_id_name_unique" UNIQUE("tenant_id","name"),
	CONSTRAINT "import_templates_kind_check" CHECK ("import_templates"."kind" in ('deposits', 'investments', 'investment_entries')),
	CONSTRAINT "import_templates_name_check" CHECK (btrim("import_templates"."name") <> '' and char_length("import_templates"."name") <= 80),
	CONSTRAINT "import_templates_mapping_check" CHECK (jsonb_typeof("import_templates"."mapping") = 'object')
);
--> statement-breakpoint
ALTER TABLE "import_templates" ADD CONSTRAINT "import_templates_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;