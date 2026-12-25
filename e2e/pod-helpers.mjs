/** Signing in as a test account, and looking at the pod without the app. */
import { expect } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { Parser, Store } from "n3";
import { DATA_DIR, PASSWORD, podOf, POD_URL, webIdOf } from "./accounts.mjs";

/** From the app's sign-in screen, through the server's own login and consent pages, back to the app. */
export async function signIn(page, name, identifier = POD_URL) {
  await page.getByLabel("Pod or WebID").fill(identifier);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(`${POD_URL}**`);
  await page.getByLabel("Email").fill(`${name}@example.org`);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByRole("button", { name: "Authorize" }).click();
}

/** The files a container holds, read from the server's disk: what is really there, whatever the app shows. */
export async function listPod(name, folder) {
  try {
    return (await readdir(join(DATA_DIR, "pods", name, folder), { withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name).sort();
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}

/** A file in the pod, as text. */
export const readPodText = (name, path) => readFile(join(DATA_DIR, "pods", name, path), "utf8");

/** A Turtle document in the pod, parsed. */
export async function readPod(name, path) {
  const url = podOf(name) + path;
  const store = new Store(new Parser({ baseIRI: url }).parse(await readPodText(name, path)));
  return {
    url,
    store,
    /** Every value of a property of `#fragment`. */
    values: (fragment, predicate) => store.getObjects(`${url}#${fragment}`, predicate, null).map((o) => o.value),
  };
}

/** Nobody but the owner may read this. */
export async function expectPrivate(request, url) {
  const res = await request.get(url, { headers: { accept: "text/turtle" } });
  expect(res.status(), `${url} read without signing in`).toBe(401);
}

/** A `fetch` signed in as an account without a browser, the way a bot or a server would be. */
async function ownerFetch(name) {
  const json = { "content-type": "application/json" };
  const account = async (url, token, body) => {
    const res = await fetch(url, { method: body ? "POST" : "GET", headers: { ...(body && json), ...(token && { authorization: `CSS-Account-Token ${token}` }) }, body: body && JSON.stringify(body) });
    if (!res.ok) throw new Error(`${url} answered ${res.status}: ${await res.text()}`);
    return res.json();
  };
  const { controls } = await account(`${POD_URL}.account/`);
  const { authorization } = await account(controls.password.login, "", { email: `${name}@example.org`, password: PASSWORD });
  const mine = await account(`${POD_URL}.account/`, authorization);
  const client = await account(mine.controls.account.clientCredentials, authorization, { name: "e2e", webId: webIdOf(name) });

  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(publicKey)), alg: "ES256" };
  const proof = (url, method) =>
    new SignJWT({ htu: url, htm: method }).setProtectedHeader({ alg: "ES256", typ: "dpop+jwt", jwk }).setIssuedAt().setJti(crypto.randomUUID()).sign(privateKey);
  const tokenUrl = `${POD_URL}.oidc/token`;
  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${encodeURIComponent(client.id)}:${encodeURIComponent(client.secret)}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
      dpop: await proof(tokenUrl, "POST"),
    },
    body: "grant_type=client_credentials&scope=webid",
  });
  const { access_token: token } = await res.json();
  if (!token) throw new Error(`No access token for ${name} (${res.status})`);
  return async (url, init = {}) => fetch(url, { ...init, headers: { ...init.headers, authorization: `DPoP ${token}`, dpop: await proof(url, init.method ?? "GET") } });
}

/** Another program with the owner's rights adds one statement to a document, through the server. */
export async function addTriple(name, path, fragment, predicate, value) {
  const fetch = await ownerFetch(name);
  const res = await fetch(podOf(name) + path, {
    method: "PATCH",
    headers: { "content-type": "application/sparql-update" },
    body: `INSERT DATA { <#${fragment}> <${predicate}> ${JSON.stringify(value)} }`,
  });
  expect(res.ok, `PATCH ${path} answered ${res.status}`).toBe(true);
}
