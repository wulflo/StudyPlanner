/* Aplica el tema guardado antes del primer pintado para que el splash de
   arranque no parpadee. Es un script clásico (bloqueante) en public/ porque la
   CSP de producción solo permite script-src 'self'. theme.ts vuelve a aplicar
   el tema completo (acento y tokens) al evaluarse el bundle. */
(() => {
  let stored = null;
  try {
    stored = localStorage.getItem("study-planner.theme");
  } catch {
    /* Sin almacenamiento disponible se queda el tema del sistema. */
  }
  const mode = stored === "light" || stored === "dark" ? stored : "system";
  const dark =
    mode === "dark" ||
    (mode === "system" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
})();
