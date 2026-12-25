# ADR 013 — The type index says what is where

**Status:** proposed · **Applies to:** apps built from the kit

## Context

Apps now read each other's records: the CRM shows people from Contacts, Events
will show machines from Inventory. Each knew the other's folder by heart, so
moving a folder, or a second app keeping the same kind of record, would break
readers with no error.

## Decision

Apps use the [type index](https://solid.github.io/type-indexes/), a list in the
user's own pod, through one file copied between apps, `src/lib/typeIndex.ts`.

1. The app that owns the records adds an entry after a save: their class,
   where they are, and `dct:conformsTo` the standard they follow.
2. A reader asks for a class **and** a standard, then falls back to the usual
   folder. A class alone also matches records written in another shape.
3. Only the private index is written. If the pod has none, it is made at
   `settings/privateTypeIndex.ttl` and linked from the profile (or the
   preferences file). That link is the one thing an app writes to a profile.
4. Registering never gets in the way of a save: it runs after it, and a
   failure is tried again at the next one.
5. An app does not yet let the index move its own folder: it always writes to
   its usual one.

## Consequences

- [ADR 001](001-index-vs-truth.md) says apps never read an index. It means the
  provider's search indexes, copied from pods. The type index is a document in
  the pod, holds only addresses, and losing it loses no record.
- The type index is a draft specification (2023), not a W3C standard.
- An entry is an address of the standard in someone's pod: the standards'
  addresses must be final before this ships.
