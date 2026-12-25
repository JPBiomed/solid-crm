import { describe, expect, it } from "vitest";
import { getDataset } from "../lib/dataset";
import { contactToThing, emptyContact, thingToContact, type Contact } from "./model";
import { contactFrom, datasetToBook, NO_BOOK, notInCrm, onlyHere, suggestPerson, withPeople } from "./people";

const BOOK = "https://pod.example/contacts/people.ttl";
const CRM_FILE = "https://pod.example/crm/contacts.ttl";

/** As the Contacts app writes it. */
const TURTLE = `
@prefix v: <http://www.w3.org/2006/vcard/ns#> . @prefix s: <https://schema.org/> .
@prefix sc: <https://w3id.org/solid-contacts/vocab#> . @prefix dct: <http://purl.org/dc/terms/> .
<#ana> a v:Individual, s:Person ; v:fn "Ana New" ; v:title "Director" ; v:organization-name "Lab" ;
  v:hasEmail <#ana-e0> ; v:hasTelephone <#ana-t0> ; sc:matrixId "@ana:x.org" ; v:url <https://ana.example/>, <javascript:alert(1)> ;
  s:sameAs <https://orcid.org/1>, <https://www.linkedin.com/in/ana/> ; s:identifier "crm:${CRM_FILE}#c1" .
<#ana-e0> a v:Work ; v:value <mailto:ana@new.org> .
<#ana-t0> v:value <tel:+32470123456> .
<#bob> a v:Individual ; v:fn "Bob" ; v:hasEmail <mailto:bob@x.org> .
<#gone> dct:isReplacedBy <#bob> .
<#trash> a v:Individual ; v:fn "Trashed" ; sc:trashedAt "2026-12-01T00:00:00Z"^^<http://www.w3.org/2001/XMLSchema#dateTime> .
`;
const book = async () =>
  datasetToBook(
    await getDataset(BOOK, {
      fetch: (async () => {
        const res = new Response(TURTLE, { headers: { "Content-Type": "text/turtle" } });
        Object.defineProperty(res, "url", { value: BOOK });
        return res;
      }) as typeof fetch,
    })
  );
const contact = (c: Partial<Contact>): Contact => ({ ...emptyContact(), id: `${CRM_FILE}#c1`, name: "Ana Old", ...c });

describe("people from Contacts", () => {
  it("reads what the Contacts app writes", async () => {
    const [ana] = (await book()).people;
    expect(ana).toMatchObject({
      name: "Ana New", role: "Director", company: "Lab", emails: ["ana@new.org"], phones: ["+32470123456"],
      linkedin: "https://www.linkedin.com/in/ana/", matrixId: "@ana:x.org", links: ["https://ana.example/"], trashed: false,
    });
  });

  it("shows them over the CRM's copy, and keeps what only the CRM knows", async () => {
    const mine = contact({ role: "Maker", emails: ["ANA@new.org", "ana@old.org"], phones: ["0470 12 34 56"], tags: ["fablab"], note: "met" });
    const [c] = withPeople([mine], await book()); // linked by the crm: id Contacts kept
    expect(c).toMatchObject({ id: mine.id, person: `${BOOK}#ana`, name: "Ana New", role: "Director", tags: ["fablab"], note: "met" });
    expect(c.emails).toEqual(["ana@new.org", "ana@old.org"]);
    expect(c.phones).toEqual(["+32470123456"]);
    expect(onlyHere(c, "emails")).toEqual(["ana@old.org"]);
  });

  it("saves the link and the values last shown, for when Contacts cannot be read", async () => {
    const [c] = withPeople([contact({})], await book());
    const [again] = withPeople([thingToContact(contactToThing(c))!], { ...NO_BOOK, readable: false });
    expect(again).toMatchObject({ person: `${BOOK}#ana`, name: "Ana New", emails: ["ana@new.org"] });
    expect(again.shared).toBeUndefined();
  });

  it("follows someone merged into another card", async () => {
    const [c] = withPeople([contact({ person: `${BOOK}#gone` })], await book());
    expect(c).toMatchObject({ name: "Bob", person: `${BOOK}#bob` });
  });

  it("offers people who are not in the CRM, nor in the trash", async () => {
    const b = await book();
    const contacts = withPeople([contact({})], b);
    expect(notInCrm(contacts, b).map((p) => p.name)).toEqual(["Bob"]);
    const added = contactFrom(notInCrm(contacts, b)[0]);
    expect(added).toMatchObject({ id: "", name: "Bob", person: `${BOOK}#bob`, source: "contacts" });
    expect(notInCrm([...contacts, added], b)).toEqual([]);
  });

  it("suggests a match by email, never on a name", async () => {
    const b = await book();
    const other = contact({ id: `${CRM_FILE}#c2`, name: "Robert", emails: ["BOB@x.org"] });
    expect(suggestPerson(other, [other], b)?.name).toBe("Bob");
    expect(suggestPerson({ ...other, name: "Bob", emails: [] }, [other], b)).toBeUndefined();
  });
});
