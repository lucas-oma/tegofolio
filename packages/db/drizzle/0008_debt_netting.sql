ALTER TABLE "holdings_snapshots" ADD COLUMN "overdue_amount" numeric(28, 10);--> statement-breakpoint
ALTER TABLE "holdings_snapshots" ADD CONSTRAINT "holdings_snapshots_overdue_amount_check" CHECK ("holdings_snapshots"."overdue_amount" is null or ("holdings_snapshots"."overdue_amount" >= 0 and "holdings_snapshots"."overdue_amount" <= "holdings_snapshots"."principal_amount"));--> statement-breakpoint
-- The yes/no rule `netsDebts` becomes `debtNetting`: true meant every debt, false meant none.
UPDATE "insurance_scheme_versions"
SET "rules" = ("rules" - 'netsDebts')
	|| jsonb_build_object(
		'debtNetting', CASE WHEN ("rules" ->> 'netsDebts') = 'true' THEN 'all' ELSE 'none' END,
		'sources', (("rules" -> 'sources') - 'netsDebts')
			|| jsonb_build_object('debtNetting', "rules" -> 'sources' -> 'netsDebts')
	)
WHERE "rules" ? 'netsDebts';
