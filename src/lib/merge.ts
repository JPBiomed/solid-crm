/**
 * Writes a record over the copy already in the pod without erasing what other
 * apps added to it.
 *
 * What went wrong before: a record was saved by building its Thing from
 * scratch and putting it in the document. solid-client sends the difference,
 * so every triple this app did not know about went out as a deletion. A field
 * another app had added to a person disappeared at the next save here, with
 * no error on either side.
 *
 * `next` is the record as this app writes it, `owned` the predicates it
 * writes. An owned predicate is replaced, including when `next` has no value
 * for it (that is how a field is cleared). Everything else is kept, and
 * `rdf:type` should not be in `owned`, so a type another app added stays.
 *
 * Inside an owned predicate, values this app cannot read are kept too: nobody
 * saw them on screen, so nobody chose to remove them. That is any
 * language-tagged string, blank node or literal of a type not listed below,
 * and any IRI `reads` says no to (a `schema:sameAs` that is not LinkedIn, in
 * an app that only shows LinkedIn).
 *
 * `existing` must come from a fresh read, never from what a screen showed.
 */
import type { Thing } from "@inrupt/solid-client";

type Predicates = Thing["predicates"];
type Objects = Predicates[string];

const XSD = "http://www.w3.org/2001/XMLSchema#";

/** The literal types the apps read and write. Others (an xsd:date, say) read as empty. */
const READ_LITERALS = new Set(["string", "dateTime", "boolean", "integer"].map((t) => XSD + t));

export interface Owned {
  /** Every predicate the app writes on this record, `rdf:type` left out. */
  predicates: readonly string[];
  /** Whether the app can read this IRI under this predicate. Default: it can. */
  reads?: (predicate: string, iri: string) => boolean;
}

/** What is left of an owned predicate once the values the app reads are taken out. */
function unread(o: Objects, reads: (iri: string) => boolean): Objects {
  return {
    ...o,
    literals: Object.fromEntries(Object.entries(o.literals ?? {}).filter(([type]) => !READ_LITERALS.has(type))),
    namedNodes: (o.namedNodes ?? []).filter((iri) => !reads(iri)),
  };
}

const union = <T>(a: readonly T[] = [], b: readonly T[] = []): T[] => [...new Set([...a, ...b])];

function unionMap(a: Readonly<Record<string, readonly string[]>> = {}, b: Readonly<Record<string, readonly string[]>> = {}) {
  return Object.fromEntries(union(Object.keys(a), Object.keys(b)).map((k) => [k, union(a[k], b[k])]));
}

function combine(a: Objects = {}, b: Objects = {}): Objects {
  return {
    literals: unionMap(a.literals, b.literals),
    langStrings: unionMap(a.langStrings, b.langStrings),
    namedNodes: union(a.namedNodes, b.namedNodes),
    blankNodes: union(a.blankNodes, b.blankNodes),
  };
}

/** `next`, plus everything on `existing` that is not this app's to replace. Keeps `next`'s IRI. */
export function mergeThing(existing: Thing | null, next: Thing, owned: Owned): Thing {
  if (!existing) return next;
  const mine = new Set(owned.predicates);
  const reads = owned.reads ?? (() => true);
  const predicates: Record<string, Objects> = { ...next.predicates };
  for (const [p, objects] of Object.entries(existing.predicates)) {
    const kept = mine.has(p) ? unread(objects, (iri) => reads(p, iri)) : objects;
    predicates[p] = combine(kept, next.predicates[p]);
  }
  return { ...next, predicates };
}
