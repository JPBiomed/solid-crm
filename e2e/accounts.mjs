/** The test server's address and accounts, shared by the server and the tests. */
import { fileURLToPath } from "node:url";

export const POD_PORT = 3456;
export const POD_URL = `http://localhost:${POD_PORT}/`;
export const APP_PORT = 4173;
export const APP_URL = `http://localhost:${APP_PORT}/`;
/** `lab` is the space's own account; `visitor` is someone with no access to it. */
export const ACCOUNTS = ["lab", "visitor"];
/** Not a secret: it only opens the throwaway server above. */
export const PASSWORD = "test-only";
export const DATA_DIR = fileURLToPath(new URL("./.data", import.meta.url));

export const podOf = (name) => `${POD_URL}${name}/`;
export const webIdOf = (name) => `${podOf(name)}profile/card#me`;
