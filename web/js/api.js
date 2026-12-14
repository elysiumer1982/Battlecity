// Small fetch wrapper for the PHP API. The base is relative by default, so the same
// build works at http://localhost:8090/ and at https://<host>/battlecity/ (both serve
// api/ next to the client). An absolute base can be supplied by web/config.js for
// builds that run away from the API, such as the Android WebView.
const override = (window.BATTLECITY_API_BASE || "").trim();
const base = override ? (override.endsWith("/") ? override : `${override}/`) : "api/";
const BASE = new URL(base, window.location.href).href;
const TOKEN_KEY = "bc_token";
const USER_KEY = "bc_user";

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function getUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || "null");
  } catch {
    return null;
  }
}

export function saveSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export async function api(path, { method = "GET", body = null } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== null) headers["Content-Type"] = "application/json";
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(new URL(path.replace(/^\//, ""), BASE), {
    method,
    headers,
    body: body === null ? undefined : JSON.stringify(body),
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}
