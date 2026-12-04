(function () {
  try {
    var mode = localStorage.getItem("chatrepos_theme");
    if (mode !== "light" && mode !== "dark" && mode !== "system") mode = "system";
    var resolved =
      mode === "system"
        ? window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : mode;
    document.documentElement.setAttribute("data-theme-mode", mode);
    document.documentElement.setAttribute("data-theme", resolved);
    document.documentElement.style.colorScheme = resolved;
  } catch {
    // Storage can be unavailable in private browsing; system theme still works.
    var prefersDark =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.setAttribute("data-theme-mode", "system");
    document.documentElement.setAttribute("data-theme", prefersDark ? "dark" : "light");
  }
})();
