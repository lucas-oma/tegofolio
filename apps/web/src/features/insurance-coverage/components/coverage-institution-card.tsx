// SPDX-License-Identifier: AGPL-3.0-only
import { getSchemeLabel } from "@tego/jurisdictions-loader/catalog";
import { buttonVariants, Card } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { formatIsoDate } from "../../../i18n/format-iso-date";
import { Link } from "../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { OwnCoveredLines } from "../../own-coverage/components/own-covered-lines";
import { type HouseholdCoverage, type InstitutionCoverage } from "../coverage-service";
import { CoverageUnitDetails } from "./coverage-unit-details";

type CoverageInstitutionCardProps = {
  readonly institution: InstitutionCoverage;
  readonly jurisdictionCode: string;
  readonly positions: HouseholdCoverage["positions"];
};

/** Coverage at one institution: a gauge, the amounts and the reasons for each person. */
export async function CoverageInstitutionCard(props: CoverageInstitutionCardProps) {
  const { institution, jurisdictionCode, positions } = props;
  const locale = await getLocale();
  const t = await getTranslations("coverage");
  const tWhatIf = await getTranslations("whatIf");
  const tResolutions = await getTranslations("resolutions");
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const schemeName = getSchemeLabel({
    jurisdictionCode,
    schemeId: institution.schemeId,
    language: locale,
  })?.shortName;

  return (
    <Card className="flex flex-col gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-row-title font-semibold">{institution.name}</h3>
        {institution.isMember ? (
          <span className="text-meta text-muted-foreground">{schemeName ?? institution.schemeId}</span>
        ) : null}
      </div>
      {institution.resolution === undefined ? null : (
        <p className="rounded-md bg-uncovered-soft px-3 py-2 text-sm text-uncovered-foreground">
          {tResolutions("coverageNotice", {
            date: formatIsoDate(institution.resolution.resolutionDate, {
              locale: formatLocale,
              dateStyle: "medium",
            }),
          })}
        </p>
      )}
      {institution.isMember ? null : <p className="text-meta text-muted-foreground">{t("notMember")}</p>}
      {institution.units.map((unit) => (
        <CoverageUnitDetails
          key={`${unit.ownerId ?? ""}/${unit.accountId ?? ""}/${unit.ownershipCategory ?? ""}`}
          unit={unit}
          ownerName={unit.ownerName ?? undefined}
          jurisdictionCode={jurisdictionCode}
          isMember={institution.isMember}
          getProductName={(positionId) => positions.get(positionId)?.instrument.name}
        >
          <OwnCoveredLines own={unit.own} />
        </CoverageUnitDetails>
      ))}
      <Link
        href={{ pathname: "/coverage/what-if", query: { institution: institution.institutionKey } }}
        className={buttonVariants({ variant: "outline", size: "small", className: "self-start" })}
      >
        {tWhatIf("open")}
      </Link>
    </Card>
  );
}
