(function () {
  try {
    var theme = localStorage.getItem("chatrepos_theme");
    if (theme === "light" || theme === "dark") {
      document.documentElement.setAttribute("data-theme", theme);
    }
  } catch {
    // Storage can be unavailable in private browsing; system theme still works.
  }
})();
