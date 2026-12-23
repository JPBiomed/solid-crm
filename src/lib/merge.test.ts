import {
  addDatetime, addStringNoLocale, addStringWithLocale, addUrl, createThing, getDatetime, getStringNoLocale,
  getStringNoLocaleAll, getStringWithLocale, getUrlAll,
} from "@inrupt/solid-client";
import { describe, expect, it } from "vitest";
import { mergeThing } from "./merge";

const url = "https://pod.example/people.ttl#ana";
const NAME = "https://schema.org/name";
const LINK = "https://schema.org/sameAs";
const TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const OTHER = "https://other.example/ns#field";
const owned = { predicates: [NAME, LINK], reads: (p: string, iri: string) => p !== LINK || iri.includes("linkedin.com") };

describe("mergeThing", () => {
  it("replaces the app's own values and keeps another app's", () => {
    let old = addStringNoLocale(createThing({ url }), NAME, "Ana");
    old = addStringNoLocale(old, OTHER, "theirs");
    const merged = mergeThing(old, addStringNoLocale(createThing({ url }), NAME, "Ana B"), owned);
    expect(getStringNoLocaleAll(merged, NAME)).toEqual(["Ana B"]);
    expect(getStringNoLocale(merged, OTHER)).toBe("theirs");
  });

  it("clears an owned field the new record leaves out", () => {
    const old = addStringNoLocale(createThing({ url }), NAME, "Ana");
    expect(getStringNoLocaleAll(mergeThing(old, createThing({ url }), owned), NAME)).toEqual([]);
  });

  it("adds types without dropping or repeating any", () => {
    const old = addUrl(addUrl(createThing({ url }), TYPE, "https://a.example/A"), TYPE, "https://b.example/B");
    const merged = mergeThing(old, addUrl(createThing({ url }), TYPE, "https://a.example/A"), owned);
    expect(getUrlAll(merged, TYPE).sort()).toEqual(["https://a.example/A", "https://b.example/B"]);
  });

  it("keeps values under an owned predicate that the app cannot read", () => {
    let old = addStringWithLocale(createThing({ url }), NAME, "Anne", "fr");
    old = addUrl(addUrl(old, LINK, "https://orcid.org/1"), LINK, "https://linkedin.com/in/ana");
    const merged = mergeThing(old, addStringNoLocale(createThing({ url }), NAME, "Ana"), owned);
    expect(getStringWithLocale(merged, NAME, "fr")).toBe("Anne");
    expect(getStringNoLocale(merged, NAME)).toBe("Ana");
    expect(getUrlAll(merged, LINK)).toEqual(["https://orcid.org/1"]);
  });

  it("returns the record as is when there is nothing in the pod yet", () => {
    const next = addDatetime(createThing({ url }), OTHER, new Date(0));
    expect(mergeThing(null, next, owned)).toBe(next);
    expect(getDatetime(next, OTHER)).toEqual(new Date(0));
  });
});
