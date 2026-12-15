/**
 * Where the portal keeps credentials. The account token lives in localStorage so a sign-in
 * survives a restart; the admin token only for the tab (sessionStorage).
 */
const USER_KEY = "glossa_user_token";
const ADMIN_KEY = "glossa_admin_token";

function read(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function write(storage: Storage, key: string, value: string | null) {
  try {
    if (value) storage.setItem(key, value);
    else storage.removeItem(key);
  } catch {
    // Storage disabled: the session simply does not persist.
  }
}

export const userSession = {
  get: () => read(localStorage, USER_KEY),
  set: (token: string | null) => write(localStorage, USER_KEY, token),
};

export const adminSession = {
  get: () => read(sessionStorage, ADMIN_KEY),
  set: (token: string | null) => write(sessionStorage, ADMIN_KEY, token),
};
