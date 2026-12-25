import { beforeEach, describe, expect, it, vi } from "vitest";

const pod = new Map<string, string>();
const refuse = new Map<string, number>();
const writes: string[] = [];

/** A pod small enough to read here: PUT stores, and a PATCH that only inserts appends. */
vi.mock("./auth", () => ({
  authFetch: async (input: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const answer = (status: number, body = "") => {
      const res = new Response(body, { status, headers: { "Content-Type": "text/turtle" } });
      Object.defineProperty(res, "url", { value: input });
      return res;
    };
    if (refuse.has(input)) return answer(refuse.get(input)!);
    if (method === "GET") return pod.has(input) ? answer(200, pod.get(input)) : answer(404);
    writes.push(`${method} ${input}`);
    const body = String(init?.body);
    if (method === "PUT") pod.set(input, body);
    else {
      expect(body).not.toContain("DELETE");
      pod.set(input, `${pod.get(input)}\n${body.match(/INSERT DATA \{([\s\S]*)\};/)![1]}`);
    }
    return answer(200);
  },
}));

const { findInTypeIndex, registerAfterSave, registerInTypeIndex } = await import("./typeIndex");

const POD = "https://pod.example/ann/";
const PROFILE = `${POD}profile/card`;
const ME = `${PROFILE}#me`;
const INDEX = `${POD}settings/privateTypeIndex.ttl`;
const PEOPLE = {
  forClass: "http://www.w3.org/2006/vcard/ns#Individual",
  standard: "https://mapsofmaking.org/ns/standards/person/1",
  location: `${POD}contacts/people.ttl`,
};
const find = () => findInTypeIndex(ME, PEOPLE.forClass, PEOPLE.standard);

beforeEach(() => {
  pod.clear();
  refuse.clear();
  writes.length = 0;
  pod.set(PROFILE, `<#me> <http://xmlns.com/foaf/0.1/name> "Ann" .`);
});

describe("type index", () => {
  it("makes the index, links it from the profile, and is found again", async () => {
    expect(await find()).toEqual([]);
    await registerInTypeIndex(ME, POD, PEOPLE);
    expect(writes).toEqual([`PUT ${INDEX}`, `PATCH ${PROFILE}`]);
    expect(pod.get(PROFILE)).toContain("Ann");
    expect(await find()).toEqual([PEOPLE.location]);
  });

  it("adds an entry once, beside those of other apps", async () => {
    await registerInTypeIndex(ME, POD, PEOPLE);
    const machines = { forClass: "https://mapsofmaking.org/ns/iop#Equipment", standard: "urn:m", location: `${POD}inventory/items/` };
    await registerInTypeIndex(ME, POD, machines);
    writes.length = 0;
    await registerInTypeIndex(ME, POD, PEOPLE);
    expect(writes).toEqual([]);
    expect(await find()).toEqual([PEOPLE.location]);
    expect(await findInTypeIndex(ME, machines.forClass, machines.standard)).toEqual([machines.location]);
    expect(pod.get(INDEX)).toContain("instanceContainer");
  });

  it("uses the index and the preferences file the pod already has", async () => {
    pod.set(PROFILE, `<#me> <http://www.w3.org/ns/pim/space#preferencesFile> <${POD}settings/prefs.ttl> .`);
    pod.set(`${POD}settings/prefs.ttl`, `<${ME}> <http://www.w3.org/ns/solid/terms#privateTypeIndex> <${POD}other/index.ttl> .`);
    pod.set(`${POD}other/index.ttl`, "");
    await registerInTypeIndex(ME, POD, PEOPLE);
    expect(writes).toEqual([`PATCH ${POD}other/index.ttl`]);
    expect(await find()).toEqual([PEOPLE.location]);
  });

  it("leaves out people kept in another shape", async () => {
    pod.set(PROFILE, `<#me> <http://www.w3.org/ns/solid/terms#publicTypeIndex> <${POD}pub.ttl> .`);
    pod.set(`${POD}pub.ttl`, `<#x> <http://www.w3.org/ns/solid/terms#forClass> <${PEOPLE.forClass}> ; <http://www.w3.org/ns/solid/terms#instance> <${POD}book.ttl> .`);
    expect(await find()).toEqual([]);
  });

  it("writes nothing when the index cannot be read", async () => {
    refuse.set(INDEX, 403);
    await expect(registerInTypeIndex(ME, POD, PEOPLE)).rejects.toMatchObject({ statusCode: 403 });
    expect(writes).toEqual([]);
    refuse.set(PROFILE, 500);
    expect(await find()).toEqual([]);
  });

  it("registers once per session, and tries again after a failure", async () => {
    const saved = registerAfterSave(ME, POD, PEOPLE);
    refuse.set(PROFILE, 500);
    saved();
    await vi.waitFor(async () => {
      refuse.clear();
      saved();
      expect(await find()).toEqual([PEOPLE.location]);
    });
    const count = writes.length;
    saved();
    await new Promise((r) => setTimeout(r, 20));
    expect(writes).toHaveLength(count);
  });
});
