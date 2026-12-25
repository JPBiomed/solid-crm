import { addStringNoLocale, addUrl, createSolidDataset, getStringNoLocale, getThing, getUrlAll, setThing, type SolidDataset, type Thing } from "@inrupt/solid-client";
import { describe, expect, it } from "vitest";
import {
  contactToThing, emptyContact, emptyInteraction, emptyOrganization, emptyProject, emptyTask, interactionToThing,
  organizationToThing, OWNED, projectToThing, stageToThing, taskToThing,
} from "./model";
import { CrmStore, type Collection } from "./store";
import { RDF_TYPE, SCHEMA, VCARD } from "./vocab";

const THEIRS = "https://other.example/ns#field";

/** A pod held in memory, which another app can write to between saves. */
class MemoryStore extends CrmStore {
  docs = new Map<Collection, SolidDataset>();
  constructor() {
    super("https://pod.example/");
  }
  protected async read(c: Collection): Promise<SolidDataset> {
    return this.docs.get(c) ?? createSolidDataset();
  }
  protected async readFresh(c: Collection): Promise<SolidDataset> {
    return this.read(c);
  }
  protected async write(c: Collection, ds: SolidDataset): Promise<void> {
    this.docs.set(c, ds);
  }
  edit(c: Collection, url: string, change: (t: Thing) => Thing): void {
    this.docs.set(c, setThing(this.docs.get(c)!, change(getThing(this.docs.get(c)!, url)!)));
  }
}

describe("saving keeps what other apps added", () => {
  it("on a contact, while the CRM's fields change and clear", async () => {
    const s = new MemoryStore();
    const saved = await s.save("contacts", { ...emptyContact(), name: "Ana", role: "Maker", emails: ["a@x.org"] }, (r) => contactToThing(r));
    const node = "https://pod.example/contacts/people.ttl#ana-e0";
    s.edit("contacts", saved.id, (t) =>
      addUrl(addUrl(addUrl(addStringNoLocale(t, THEIRS, "theirs"), RDF_TYPE, "https://other.example/Donor"), VCARD("hasEmail"), node), SCHEMA("sameAs"), "https://orcid.org/1")
    );
    await s.save("contacts", { ...saved, name: "Anna", role: "", emails: ["b@x.org"] }, (r) => contactToThing(r));
    expect((await s.load()).contacts).toMatchObject([{ name: "Anna", role: "", emails: ["b@x.org"], linkedin: "" }]);
    const t = getThing(s.docs.get("contacts")!, saved.id)!;
    expect(getStringNoLocale(t, THEIRS)).toBe("theirs");
    expect(getUrlAll(t, RDF_TYPE)).toContain("https://other.example/Donor");
    expect(getUrlAll(t, VCARD("hasEmail")).sort()).toEqual([node, "mailto:b@x.org"].sort());
    expect(getUrlAll(t, SCHEMA("sameAs"))).toEqual(["https://orcid.org/1"]);
  });

  it("when saving many, and on a renamed stage", async () => {
    const s = new MemoryStore();
    const [p] = await s.saveMany("projects", [{ ...emptyProject(), name: "Map" }], (r) => projectToThing(r));
    s.edit("projects", p.id, (t) => addStringNoLocale(t, THEIRS, "theirs"));
    await s.saveMany("projects", [{ ...p, stage: "active" }], (r) => projectToThing(r));
    expect(getStringNoLocale(getThing(s.docs.get("projects")!, p.id)!, THEIRS)).toBe("theirs");
    expect((await s.load()).projects[0].stage).toBe("active");

    const { stages } = await s.load();
    await s.saveStages(stages);
    s.edit("settings", stages[0].id, (t) => addStringNoLocale(t, THEIRS, "theirs"));
    await s.saveStages([{ ...stages[1] }, { ...stages[0], label: "Spark" }]);
    expect((await s.load()).stages.map((x) => x.label)).toEqual([stages[1].label, "Spark"]);
    expect(getStringNoLocale(getThing(s.docs.get("settings")!, stages[0].id)!, THEIRS)).toBe("theirs");
  });
});

describe("the lists of predicates the CRM owns", () => {
  const id = "https://pod.example/x#1";
  const about = ["https://pod.example/x#2"];
  const full: Record<Collection, Thing> = {
    contacts: contactToThing({
      ...emptyContact(), id, name: "a", emails: ["a@x.org"], phones: ["1"], role: "a", orgs: about,
      linkedin: "https://www.linkedin.com/in/a/", linkedinStatus: "met", connectedOn: "2026-01-01", matrixId: "@a:b",
      links: ["https://a.example/"], tags: ["a"], note: "a", externalIds: ["a"], person: "https://pod.example/contacts/people.ttl#a",
    }),
    organizations: organizationToThing({ ...emptyOrganization(), id, name: "a", website: "https://a.example/", location: "a", tags: ["a"], note: "a" }),
    projects: projectToThing({ ...emptyProject(), id, name: "a", description: "a", members: about, start: "2026-01-01", end: "2026-01-01", tags: ["a"] }),
    interactions: interactionToThing({ ...emptyInteraction(about), id, title: "a", body: "a", externalId: "a" }),
    tasks: taskToThing({ ...emptyTask(about), id, title: "a", due: "2026-01-01", note: "a" }),
    settings: stageToThing({ id, key: "a", label: "a", position: 0 }),
  };
  it.each(Object.keys(full) as Collection[])("%s: hold everything it writes, or a cleared field would come back", (c) => {
    expect(Object.keys(full[c].predicates).sort()).toEqual([...OWNED[c].predicates, RDF_TYPE].sort());
  });
});
