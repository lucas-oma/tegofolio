// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, type Result } from "@tego/core";

import { type Provider, type ProviderKind } from "./provider-types";

/** Providers available to the app, grouped by kind. */
export type ProviderRegistry = {
  /** Every provider of `kind`, in registration order. */
  list<Kind extends ProviderKind>(kind: Kind): readonly Extract<Provider, { kind: Kind }>[];
  /** The provider with this id, if it's of the expected kind. */
  find<Kind extends ProviderKind>(kind: Kind, id: string): Extract<Provider, { kind: Kind }> | undefined;
};

/** Returned when two providers share an id. */
export type DuplicateProviderError = { readonly code: "duplicate_provider_id"; readonly providerId: string };

function isOfKind<Kind extends ProviderKind>(
  provider: Provider,
  kind: Kind,
): provider is Extract<Provider, { kind: Kind }> {
  return provider.kind === kind;
}

/**
 * Builds a registry from the providers registered by enabled packs and by the deployment (e.g. cloud
 * modules). Ids must be unique, because they're recorded as the source of every value.
 */
export function createProviderRegistry(
  providers: readonly Provider[],
): Result<ProviderRegistry, DuplicateProviderError> {
  const seen = new Set<string>();
  for (const provider of providers) {
    if (seen.has(provider.id)) {
      return err({ code: "duplicate_provider_id", providerId: provider.id });
    }
    seen.add(provider.id);
  }
  const list = <Kind extends ProviderKind>(kind: Kind): Extract<Provider, { kind: Kind }>[] =>
    providers.filter((provider) => isOfKind(provider, kind));
  return ok({
    list,
    find: (kind, id) => list(kind).find((provider) => provider.id === id),
  });
}
