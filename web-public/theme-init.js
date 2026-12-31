(() => {
  let mode = "system";
  try {
    const saved = localStorage.getItem("newmeet:theme");
    if (saved === "light" || saved === "dark") mode = saved;
  } catch {
    // Use the system appearance when local settings are unavailable.
  }
  const dark = mode === "dark" ||
    (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
  root.dataset.themeMode = mode;
})();
