/**
 * The type index: a list in the user's own pod of what is kept where, so one
 * app finds another's data without assuming its folder (ADR 013).
 * https://solid.github.io/type-indexes/
 *
 * The app that owns the data adds itself after a save; an app that reads
 * someone else's data looks here first, then in the usual folder. Each entry
 * carries the standard its data follows (`dct:conformsTo`): `vcard:Individual`
 * alone would also match address books written in another shape.
 *
 * Only the private index is written. The public one tells everybody what is in
 * the pod, and opening it to them is a matter of access (Backoffice's job).
 */
import {
  addUrl,
  createSolidDataset,
  createThing,
  FetchError,
  getSolidDataset,
  getThing,
  getThingAll,
  getUrl,
  getUrlAll,
  saveSolidDatasetAt,
  setThing,
  type SolidDataset,
} from "@inrupt/solid-client";
import { authFetch } from "./auth";

const SOLID = (t: string) => `http://www.w3.org/ns/solid/terms#${t}`;
const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const CONFORMS_TO = "http://purl.org/dc/terms/conformsTo";
const PREFERENCES_FILE = "http://www.w3.org/ns/pim/space#preferencesFile";

export interface Registration {
  /** The class of the records, e.g. `vcard:Individual`. */
  forClass: string;
  /** The standard they follow, e.g. `https://mapsofmaking.org/ns/standards/person/1`. */
  standard: string;
  /** A document holding them, or a container (ending in `/`) with one document each. */
  location: string;
}

interface Indexes {
  /** The document that links to the private index, or should. */
  linkFrom: string;
  privateIndex: string | null;
  publicIndex: string | null;
}

async function read(url: string): Promise<SolidDataset | null> {
  try {
    return await getSolidDataset(url, { fetch: authFetch });
  } catch (err) {
    if (err instanceof FetchError && err.statusCode === 404) return null;
    throw err;
  }
}

/** The private index is linked from the profile, or from the preferences file it names. */
async function findIndexes(webId: string): Promise<Indexes> {
  const profileDoc = webId.split("#")[0];
  const profile = await read(profileDoc);
  const me = profile && getThing(profile, webId);
  const preferences = me && getUrl(me, PREFERENCES_FILE);
  const prefs = preferences ? await read(preferences) : null;
  const mine = prefs && getThing(prefs, webId);
  return {
    linkFrom: prefs && preferences ? preferences : profileDoc,
    privateIndex: (mine && getUrl(mine, SOLID("privateTypeIndex"))) || (me && getUrl(me, SOLID("privateTypeIndex"))) || null,
    publicIndex: (me && getUrl(me, SOLID("publicTypeIndex"))) || null,
  };
}

function registrations(ds: SolidDataset | null): Registration[] {
  if (!ds) return [];
  return getThingAll(ds).flatMap((t) => {
    const places = [...getUrlAll(t, SOLID("instance")), ...getUrlAll(t, SOLID("instanceContainer"))];
    const standards = getUrlAll(t, CONFORMS_TO);
    return getUrlAll(t, SOLID("forClass")).flatMap((forClass) =>
      places.flatMap((location) => (standards.length ? standards : [""]).map((standard) => ({ forClass, standard, location })))
    );
  });
}

/**
 * Where records of this class, in this standard, are kept. Empty when the
 * index does not say or cannot be read: the caller then tries the usual folder.
 */
export async function findInTypeIndex(webId: string, forClass: string, standard: string): Promise<string[]> {
  try {
    const { privateIndex, publicIndex } = await findIndexes(webId);
    const lists = await Promise.all([privateIndex, publicIndex].map((u) => (u ? read(u).catch(() => null) : null)));
    const found = lists.flatMap(registrations).filter((r) => r.forClass === forClass && r.standard === standard);
    return [...new Set(found.map((r) => r.location))];
  } catch {
    return [];
  }
}

/**
 * Adds an entry, once. Makes the private index if the pod has none, and links
 * it from the profile. Throws when something cannot be read or written, before
 * anything is written on a guess: an index that could not be read is not an
 * index that is missing.
 */
export async function registerInTypeIndex(webId: string, podUrl: string, entry: Registration): Promise<void> {
  const { linkFrom, privateIndex, publicIndex } = await findIndexes(webId);
  const index = privateIndex ?? new URL("settings/privateTypeIndex.ttl", podUrl).href;
  const [mine, shared] = await Promise.all([read(index), publicIndex ? read(publicIndex) : null]);
  const known = [...registrations(mine), ...registrations(shared)];
  const same = (r: Registration) => r.forClass === entry.forClass && r.standard === entry.standard && r.location === entry.location;

  if (!known.some(same)) {
    let ds = mine ?? createSolidDataset();
    if (!mine) {
      let self = addUrl(createThing({ url: index }), RDF_TYPE, SOLID("TypeIndex"));
      self = addUrl(self, RDF_TYPE, SOLID("UnlistedDocument"));
      ds = setThing(ds, self);
    }
    let t = createThing({ url: `${index}#${crypto.randomUUID()}` });
    t = addUrl(t, RDF_TYPE, SOLID("TypeRegistration"));
    t = addUrl(t, SOLID("forClass"), entry.forClass);
    t = addUrl(t, SOLID(entry.location.endsWith("/") ? "instanceContainer" : "instance"), entry.location);
    t = addUrl(t, CONFORMS_TO, entry.standard);
    await saveSolidDatasetAt(index, setThing(ds, t), { fetch: authFetch });
  }

  // Last, so the profile never points at an index that is not there.
  if (!privateIndex) {
    const doc = (await read(linkFrom)) ?? createSolidDataset();
    const me = getThing(doc, webId) ?? createThing({ url: webId });
    await saveSolidDatasetAt(linkFrom, setThing(doc, addUrl(me, SOLID("privateTypeIndex"), index)), { fetch: authFetch });
  }
}

/**
 * For a store to call after each save: registers once per session. A failure
 * (a profile the user cannot write, say) never gets in the way of the save,
 * and the next save tries again.
 */
export function registerAfterSave(webId: string, podUrl: string, entry: Registration): () => void {
  let state: "todo" | "busy" | "done" = "todo";
  return () => {
    if (state !== "todo") return;
    state = "busy";
    registerInTypeIndex(webId, podUrl, entry).then(
      () => (state = "done"),
      () => (state = "todo")
    );
  };
}
