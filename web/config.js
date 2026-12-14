// API base used by web/js/api.js.
//
// Leave empty when the API is served next to the client (local dev and the host
// deploy both use <page>/api/). The Android workflow overwrites this file from
// the repository variable API_BASE_URL, so the WebView can call a remote API
// while the game itself stays bundled and playable offline.
window.BATTLECITY_API_BASE = "";
