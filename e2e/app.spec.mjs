/** The CRM on a real Solid server: what a person does, and what is in the pod afterwards. */
import { expect, test } from "@playwright/test";
import { podOf, webIdOf } from "./accounts.mjs";
import { expectPrivate, listPod, readPod, signIn } from "./pod-helpers.mjs";

const VCARD = "http://www.w3.org/2006/vcard/ns#";
const SCHEMA = "https://schema.org/";
const ICAL = "http://www.w3.org/2002/12/cal/ical#";

/** Every value of a property in one of the CRM's documents, whatever it is about. */
const all = async (doc, predicate) => (await readPod("lab", `crm/${doc}.ttl`)).store.getObjects(null, predicate, null).map((o) => o.value);
const contacts = (page) => page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Contacts" });

// Each test goes on from what the one before left in the pod: after a failure the rest is skipped.
test.describe.configure({ mode: "serial" });

test("a contact and their organization are in the pod as well as on the screen", async ({ page, request }) => {
  await page.goto("/");
  await signIn(page, "lab");
  await contacts(page).click();
  await page.getByRole("link", { name: "New contact" }).click();
  await page.locator('#contact-form [name="name"]').fill("Ada Lovelace");
  await page.locator('#contact-form [name="emails"]').fill("ada@example.org");
  await page.locator('#contact-form [name="newOrg"]').fill("Analytical Engines");
  await page.getByRole("button", { name: "Add contact" }).click();
  await expect(page.getByRole("heading", { name: "Ada Lovelace", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Analytical Engines" })).toBeVisible();

  expect(await all("contacts", `${VCARD}fn`)).toEqual(["Ada Lovelace"]);
  expect(await all("contacts", `${VCARD}hasEmail`)).toEqual(["mailto:ada@example.org"]);
  expect(await all("organizations", `${VCARD}fn`)).toEqual(["Analytical Engines"]);
  const [org] = await all("contacts", `${SCHEMA}worksFor`);
  expect(org).toContain(`${podOf("lab")}crm/organizations.ttl#`);

  // The app never sets access: the CRM stays closed to everyone else.
  await expectPrivate(request, `${podOf("lab")}crm/contacts.ttl`);
});

test("a logged talk and a finished task are saved, and still there after a reload", async ({ page }) => {
  await page.goto("/");
  await signIn(page, "lab");
  await contacts(page).click();
  await page.getByRole("link", { name: "Ada Lovelace" }).click();
  await page.locator('.crm-log [name="title"]').fill("Coffee at the fablab");
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.locator(".crm-timeline-item")).toContainText("Coffee at the fablab");
  expect(await all("interactions", `${SCHEMA}name`)).toEqual(["Coffee at the fablab"]);

  await page.locator('.crm-task-form [name="title"]').fill("Send the report");
  await page.locator(".crm-task-form").getByRole("button", { name: "Add" }).click();
  await expect(page.locator(".crm-task-toggle")).toBeVisible();
  await page.locator(".crm-task-toggle").click();
  await expect.poll(() => all("tasks", `${ICAL}status`)).toEqual(["COMPLETED"]);

  // The session comes back by itself, on the same contact.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Ada Lovelace", level: 1 })).toBeVisible();
  await expect(page.locator(".crm-timeline-item")).toContainText("Coffee at the fablab");
});

test("signing in with a WebID works too, and one account never sees another's contacts", async ({ page }) => {
  await page.goto("/");
  await signIn(page, "visitor", webIdOf("visitor"));
  await contacts(page).click();
  await expect(page.getByText("No contacts yet")).toBeVisible();
  await expect(page.getByText("Ada Lovelace")).toHaveCount(0);
  expect(await listPod("visitor", "crm")).toEqual([]);
});
