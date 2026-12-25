/**
 * People from the Contacts app, read and never written.
 *
 * The CRM keeps a record of its own for each contact: tags, LinkedIn status,
 * organizations, a note, and the address that projects, tasks and the timeline
 * point to. Who the person is (name, role, email, phone, LinkedIn, Matrix ID,
 * websites) comes live from their card in Contacts, linked by `crm:person`.
 *
 * What Contacts says wins. What only the CRM knows stays visible beside it,
 * and stays in the CRM's file: unlinking, or a Contacts that cannot be read,
 * must not leave a contact without a name or an email.
 */
import { getStringNoLocaleAll, getThing, getThingAll, getUrl, getUrlAll, type SolidDataset, type Thing } from "@inrupt/solid-client";
import { readLiteral } from "../lib/literal";
import { CONTACT_TYPE, emptyContact, normalizeLinkedIn, type Contact } from "./model";
import { DCT, RDF_TYPE, SCHEMA, VCARD } from "./vocab";

export const PERSON_STANDARD = "https://mapsofmaking.org/ns/standards/person/1";

/** The Contacts app's own terms (JPBiomed/solid-contacts, docs/data-model.md). */
const SC = (t: string) => `https://w3id.org/solid-contacts/vocab#${t}`;

/** The fields Contacts answers for. */
export interface Shared {
  name: string;
  role: string;
  linkedin: string;
  matrixId: string;
  emails: string[];
  phones: string[];
  links: string[];
}

export interface Person extends Shared {
  id: string;
  company: string;
  trashed: boolean;
  externalIds: string[];
}

export interface AddressBook {
  people: Person[];
  /** Addresses of people merged into someone else, and who that is now. */
  moved: Map<string, string>;
  /** False when Contacts is there but could not be read. */
  readable: boolean;
}

export const NO_BOOK: AddressBook = { people: [], moved: new Map(), readable: true };

/** `vcard:hasEmail` points at a Thing holding the `mailto:`, or at the `mailto:` itself. */
function values(ds: SolidDataset, t: Thing, predicate: string, scheme: string): string[] {
  return getUrlAll(t, predicate).flatMap((u) => {
    const node = u.startsWith(scheme) ? null : getThing(ds, u);
    const iri = node ? getUrl(node, VCARD("value")) : u;
    return iri?.startsWith(scheme) ? [decodeURIComponent(iri.slice(scheme.length))] : [];
  });
}

export function datasetToBook(ds: SolidDataset): AddressBook {
  const book: AddressBook = { people: [], moved: new Map(), readable: true };
  for (const t of getThingAll(ds)) {
    const to = getUrl(t, DCT("isReplacedBy"));
    if (to) book.moved.set(t.url, to);
    if (!getUrlAll(t, RDF_TYPE).includes(CONTACT_TYPE)) continue;
    book.people.push({
      id: t.url,
      name: readLiteral(t, VCARD("fn")) ?? "",
      role: readLiteral(t, VCARD("title")) ?? "",
      company: readLiteral(t, VCARD("organization-name")) ?? "",
      linkedin: getUrlAll(t, SCHEMA("sameAs")).map(normalizeLinkedIn).find(Boolean) ?? "",
      matrixId: readLiteral(t, SC("matrixId")) ?? "",
      emails: values(ds, t, VCARD("hasEmail"), "mailto:"),
      phones: values(ds, t, VCARD("hasTelephone"), "tel:"),
      links: getUrlAll(t, VCARD("url")).filter((u) => /^https?:/i.test(u)), // shown as links: never javascript:
      trashed: Boolean(t.predicates[SC("trashedAt")]),
      externalIds: getStringNoLocaleAll(t, SCHEMA("identifier")),
    });
  }
  return book;
}

/** The same number typed two ways ("+32 470…", "0470…") agrees on its last nine digits. */
const phoneKey = (p: string) => p.replace(/\D/g, "").slice(-9) || p;
const lower = (s: string) => s.trim().toLowerCase();

/** `theirs`, then what only `ours` has. */
function union(theirs: string[], ours: string[], key: (s: string) => string): string[] {
  const seen = new Set(theirs.map(key));
  return [...theirs, ...ours.filter((x) => !seen.has(key(x)))];
}

/** A contact with what Contacts says about the person on top. */
export function withShared(c: Contact, p: Person): Contact {
  const { name, role, linkedin, matrixId, emails, phones, links } = p;
  return {
    ...c,
    person: p.id,
    shared: { name, role, linkedin, matrixId, emails, phones, links },
    name: name || c.name,
    role: role || c.role,
    linkedin: linkedin || c.linkedin,
    matrixId: matrixId || c.matrixId,
    emails: union(emails, c.emails, lower),
    phones: union(phones, c.phones, phoneKey),
    links: union(links, c.links, lower),
  };
}

/** What the CRM adds to a list Contacts also holds: the part its form can change. */
export function onlyHere(c: Contact, list: "emails" | "phones" | "links"): string[] {
  const theirs = new Set(c.shared?.[list].map(list === "phones" ? phoneKey : lower));
  return c[list].filter((x) => !theirs.has((list === "phones" ? phoneKey : lower)(x)));
}

/**
 * Shows each linked contact as Contacts has them. Someone Contacts imported
 * from the CRM carries `crm:<contact address>`, which links them already.
 */
export function withPeople(contacts: Contact[], book: AddressBook): Contact[] {
  const byId = new Map(book.people.map((p) => [p.id, p]));
  const byContact = new Map(
    book.people.flatMap((p) => p.externalIds.filter((x) => x.startsWith("crm:")).map((x) => [x.slice(4), p] as const))
  );
  return contacts.map((c) => {
    const p = c.person ? byId.get(book.moved.get(c.person) ?? c.person) : byContact.get(c.id);
    return p ? withShared(c, p) : c;
  });
}

/** People in Contacts, out of its trash, who are not in the CRM yet. */
export function notInCrm(contacts: Contact[], book: AddressBook): Person[] {
  const linked = new Set(contacts.map((c) => c.person));
  return book.people.filter((p) => !p.trashed && !linked.has(p.id));
}

/** Who in Contacts looks like this unlinked contact: same LinkedIn, Matrix ID or email. Only ever a suggestion. */
export function suggestPerson(c: Contact, contacts: Contact[], book: AddressBook): Person | undefined {
  if (c.person) return undefined;
  const emails = new Set(c.emails.map(lower));
  return notInCrm(contacts, book).find(
    (p) =>
      (c.linkedin && p.linkedin === c.linkedin) ||
      (c.matrixId && p.matrixId === c.matrixId) ||
      p.emails.some((e) => emails.has(lower(e)))
  );
}

/** A new CRM contact for someone in Contacts. */
export function contactFrom(p: Person): Contact {
  return withShared({ ...emptyContact(), source: "contacts" }, p);
}
