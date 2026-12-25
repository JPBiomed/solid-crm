import { describe, expect, it } from "vitest";
import {
  buildThing, createSolidDataset, createThing, getSolidDataset, getSourceUrl, getThing, removeThing, saveSolidDatasetAt, setThing,
} from "@inrupt/solid-client";
import { getDataset, saveDataset } from "./dataset";

const URL_ = "https://pod.example/contacts/people.ttl";

function serving(body: string, status = 200) {
  const sent: { method: string; body: string }[] = [];
  const f = (async (_: RequestInfo | URL, init?: RequestInit) => {
    sent.push({ method: init?.method ?? "GET", body: String(init?.body ?? "") });
    const res = new Response(body, {
      status,
      headers: { "Content-Type": "text/turtle", ETag: '"1"', Link: '<http://www.w3.org/ns/ldp#Resource>; rel="type"' },
    });
    Object.defineProperty(res, "url", { value: URL_ });
    return res;
  }) as typeof fetch;
  return { f, sent };
}

const TURTLE = `
@prefix v: <http://www.w3.org/2006/vcard/ns#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
<#a> a v:Individual, <https://schema.org/Person> ; v:fn "Ann" ; v:note "Bonjour"@FR, "Hello"@en, "plain" ;
  v:hasEmail <#a-e0>, <mailto:ann@example.org> ; v:bday "1980-01-02"^^xsd:date ; v:rev 3, 3.5, true ;
  v:hasAddress [ v:locality "Brussels" ; v:geo [ v:x "1" ] ] .
<#b> v:fn "Bob" .
<#a> v:fn "Ann" .
<#a> v:fn "Annie" .
<https://elsewhere.example/x> v:fn "Not from here" .
_:shared v:fn "Blank" . <#b> v:related _:shared .
`;

/** The parser numbers blank nodes per parse, so number them by first appearance instead. */
function comparable(ds: unknown): unknown {
  const names = new Map<string, string>();
  const text = JSON.stringify(ds).replace(/_:[\w-]+/g, (b) => names.get(b) ?? (names.set(b, `_:${names.size}`), names.get(b)!));
  return JSON.parse(text);
}

describe("a dataset", () => {
  it("reads the same dataset as getSolidDataset", async () => {
    const [mine, theirs] = await Promise.all([
      getDataset(URL_, { fetch: serving(TURTLE).f }),
      getSolidDataset(URL_, { fetch: serving(TURTLE).f }),
    ]);
    expect(comparable(mine)).toEqual(comparable(theirs));
    expect(getSourceUrl(mine)).toBe(URL_);
  });

  it("reads an empty document", async () => {
    expect(await getDataset(URL_, { fetch: serving("").f })).toEqual(await getSolidDataset(URL_, { fetch: serving("").f }));
  });

  it("saves only the difference, as a PATCH", async () => {
    const { f, sent } = serving(TURTLE);
    const ds = await getDataset(URL_, { fetch: f });
    const bob = buildThing(getThing(ds, `${URL_}#b`)!).addStringNoLocale("https://schema.org/name", "Bob B").build();
    await saveSolidDatasetAt(URL_, setThing(ds, bob), { fetch: f });
    expect(sent[1].method).toBe("PATCH");
    expect(sent[1].body).toContain('"Bob B"');
    expect(sent[1].body).not.toContain("DELETE");
    expect(sent[1].body).not.toContain("Ann");
  });

  it("sends the same requests as saveSolidDatasetAt", async () => {
    const change = async (save: typeof saveDataset | typeof saveSolidDatasetAt, to = URL_) => {
      const { f, sent } = serving(TURTLE);
      let ds = await getDataset(URL_, { fetch: f });
      ds = setThing(ds, buildThing(getThing(ds, `${URL_}#a`)!).setStringNoLocale("http://www.w3.org/2006/vcard/ns#fn", "Anna").build());
      await save(to, removeThing(ds, `${URL_}#b`), { fetch: f });
      return comparable(sent[1]);
    };
    expect(await change(saveDataset)).toEqual(await change(saveSolidDatasetAt));
    // To another address: the whole document, never an empty one.
    const copy = "https://pod.example/contacts/copy.ttl";
    const sent = await change(saveDataset, copy);
    expect(sent).toEqual(await change(saveSolidDatasetAt, copy));
    expect(sent).toMatchObject({ method: "PUT", body: expect.stringContaining("Anna") });
  });

  it("creates a document that did not exist, whole", async () => {
    const { f, sent } = serving("");
    const ann = buildThing(createThing({ url: `${URL_}#a` })).addStringNoLocale("urn:n", "Ann").build();
    await saveDataset(URL_, setThing(createSolidDataset(), ann), { fetch: f });
    expect(sent[0]).toMatchObject({ method: "PUT", body: expect.stringContaining("Ann") });
  });

  it("says why a save failed", async () => {
    const ds = await getDataset(URL_, { fetch: serving(TURTLE).f });
    await expect(saveDataset(URL_, ds, { fetch: serving("no", 403).f })).rejects.toMatchObject({ statusCode: 403 });
  });

  it("fails the way getSolidDataset does", async () => {
    await expect(getDataset(URL_, { fetch: serving("no", 404).f })).rejects.toMatchObject({ statusCode: 404 });
    await expect(getDataset(URL_, { fetch: serving("<#a> nonsense").f })).rejects.toThrow(/parsing the Resource/);
  });

  it("does not slow down with the square of the size", async () => {
    const people = Array.from({ length: 5000 }, (_, i) => `<#p${i}> <urn:n> "${i}" ; <urn:a> "a" ; <urn:b> "b" ; <urn:c> "c" .`);
    const start = performance.now();
    const ds = await getDataset(URL_, { fetch: serving(people.join("\n")).f });
    expect(Object.keys(ds.graphs.default)).toHaveLength(5000);
    // About 0.2 s; the way it was before takes over 20 s.
    const p = buildThing(getThing(ds, `${URL_}#p9`)!).addStringNoLocale("urn:d", "d").build();
    await saveDataset(URL_, setThing(ds, p), { fetch: serving("").f });
    expect(performance.now() - start).toBeLessThan(5000);
  });
});
