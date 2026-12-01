const KEY = "lang";

function savedLang() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

document.addEventListener("click", (event) => {
  const link = event.target.closest("a[hreflang]");
  if (!link) return;
  try {
    localStorage.setItem(KEY, link.hreflang);
  } catch {}
});

if (location.pathname === "/") {
  const saved = savedLang();
  const browserIsTurkish = (navigator.languages?.[0] ?? navigator.language ?? "").toLowerCase().startsWith("tr");
  const wantsTurkish = saved === "tr" || (saved === null && browserIsTurkish);
  if (wantsTurkish) location.replace("/tr/");
}
