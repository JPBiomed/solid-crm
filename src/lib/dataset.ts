/**
 * `getSolidDataset` and `saveSolidDatasetAt`, for documents that hold many records.
 *
 * What went wrong before: an address book of 2,000 people took 10 to 30
 * seconds to open and as long to save one change, with the server answering in
 * under 0.1 s. solid-client 3.0.0 adds a document's triples one by one to an
 * immutable object, copying the list of every record so far for each triple:
 * twice the records, four times the wait.
 *
 * This hands solid-client the triples of one record at a time, so what it
 * copies stays small, and puts the results side by side. Same request, same
 * errors, same dataset: a test compares the two. Saving had the same fault, see
 * `saveDataset`. Remove this file if solid-client stops copying.
 */
import {
  fromRdfJsDataset,
  getSolidDataset,
  getSourceUrl,
  getTurtleParser,
  saveSolidDatasetAt,
  type SolidDataset,
  type WithServerResourceInfo,
} from "@inrupt/solid-client";

type Quads = Parameters<typeof fromRdfJsDataset>[0];
type Quad = Quads extends Iterable<infer Q> ? Q : never;

export async function getDataset(
  url: string,
  options: { fetch: typeof fetch }
): Promise<SolidDataset & WithServerResourceInfo> {
  const bySubject = new Map<string, Map<string, Quad>>();
  const turtle = getTurtleParser();
  const parser: ReturnType<typeof getTurtleParser> = {
    ...turtle,
    // Kept here instead of handed over: solid-client then has nothing to copy.
    onQuad: () =>
      turtle.onQuad((quad) => {
        const q = quad as Quad;
        const subject = `${q.subject.termType} ${q.subject.value}`;
        let mine = bySubject.get(subject);
        if (!mine) bySubject.set(subject, (mine = new Map()));
        // A triple written twice in a document is still one triple.
        const o = q.object;
        const type = o.termType === "Literal" ? [o.datatype.value, o.language] : [];
        mine.set(JSON.stringify([q.predicate.value, o.termType, o.value, ...type]), q);
      }),
  };
  const empty = await getSolidDataset(url, { ...options, parsers: { "text/turtle": parser } });

  const records: Record<string, SolidDataset["graphs"]["default"][string]> = {};
  for (const quads of bySubject.values()) {
    Object.assign(records, fromRdfJsDataset([...quads.values()] as unknown as Quads).graphs.default);
  }
  return { ...empty, graphs: { default: records } };
}

/**
 * `saveSolidDatasetAt`, without handing the saved dataset back.
 *
 * After the request, solid-client rebuilds the whole document once per record,
 * only to return it: 28 s for 3,000 people, for a value no store reads. When
 * updating a document it was read from, what is sent is the list of changes
 * alone, so the records are left out here. Anything else (a new document, or a
 * copy to another address) sends the records themselves and keeps them all.
 */
export async function saveDataset(url: string, ds: SolidDataset, options: { fetch: typeof fetch }): Promise<void> {
  const isUpdate = getSourceUrl(ds) === url && "internal_changeLog" in ds;
  await saveSolidDatasetAt(url, isUpdate ? { ...ds, graphs: { default: {} } } : ds, options);
}
