// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Card, Input } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";

import { addAccountOwnerAction, removeAccountOwnerAction } from "../owner-actions";

type OwnerItem = {
  readonly accountOwnerId: string;
  readonly name: string;
  readonly isHouseholdMember: boolean;
};

type AccountOwnersProps = {
  readonly accountId: string;
  readonly owners: readonly OwnerItem[];
  /** Household members who don't own the account yet. */
  readonly availableMembers: readonly { readonly householdMemberId: string; readonly name: string }[];
  /** The household's part, formatted ("50%"), when it isn't all of the account. */
  readonly householdPart: string | undefined;
};

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

/** Who owns the account, and a form to add or remove co-owners. */
export function AccountOwners({ accountId, owners, availableMembers, householdPart }: AccountOwnersProps) {
  const t = useTranslations("owners");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const hintId = useId();
  const [who, setWho] = useState("external");
  const [addState, addAction, isAdding] = useActionState(addAccountOwnerAction, null);
  const [removeState, removeAction, isRemoving] = useActionState(removeAccountOwnerAction, null);
  const isNamed = who === "external" || who === "new_member";

  return (
    <Card className="flex flex-col gap-4">
      <ul className="flex flex-col gap-2">
        {owners.map((owner) => (
          <li key={owner.accountOwnerId} className="flex min-h-10 items-center justify-between gap-4">
            <span className="flex flex-col">
              <span className="font-semibold">{owner.name}</span>
              {owner.isHouseholdMember ? null : (
                <span className="text-meta text-muted-foreground">{t("outside")}</span>
              )}
            </span>
            {owners.length === 1 ? null : (
              <form action={removeAction}>
                <input type="hidden" name="accountId" value={accountId} />
                <input type="hidden" name="accountOwnerId" value={owner.accountOwnerId} />
                <Button
                  type="submit"
                  variant="outline"
                  size="small"
                  disabled={isRemoving}
                  aria-label={t("removeOwner", { name: owner.name })}
                >
                  {t("remove")}
                </Button>
              </form>
            )}
          </li>
        ))}
      </ul>
      {removeState?.ok === false ? (
        <p role="alert" className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
          {tErrors(removeState.code)}
        </p>
      ) : null}
      {householdPart === undefined ? null : (
        <p className="text-meta text-muted-foreground">{t("householdPart", { part: householdPart })}</p>
      )}

      <details>
        <summary className="cursor-pointer text-sm font-medium">{t("add")}</summary>
        <form action={addAction} className="mt-4 grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="accountId" value={accountId} />
          <label className={labelClass}>
            {t("who")}
            <select
              name="who"
              value={who}
              onChange={(event) => {
                setWho(event.target.value);
              }}
              aria-describedby={hintId}
              className={selectClass}
            >
              <option value="external">{t("external")}</option>
              <option value="new_member">{t("newMember")}</option>
              {availableMembers.map((member) => (
                <option key={member.householdMemberId} value={member.householdMemberId}>
                  {member.name}
                </option>
              ))}
            </select>
          </label>
          {isNamed ? (
            <label className={labelClass}>
              {t("ownerName")}
              <Input name="ownerName" required maxLength={120} autoComplete="off" />
            </label>
          ) : null}
          <p id={hintId} className="text-meta text-muted-foreground sm:col-span-2">
            {who === "external" ? t("externalHint") : t("memberHint")}
          </p>
          {addState?.ok === false ? (
            <p
              role="alert"
              className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground sm:col-span-2"
            >
              {tErrors(addState.code)}
            </p>
          ) : null}
          <Button type="submit" disabled={isAdding} className="sm:col-span-2">
            {isAdding ? tForms("saving") : t("submit")}
          </Button>
        </form>
      </details>
    </Card>
  );
}
