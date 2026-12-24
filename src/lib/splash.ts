/** Duración mínima visible del splash para evitar el parpadeo de un frame. */
const MIN_VISIBLE_MS = 420;
/** Debe coincidir con la transición de opacidad de #app-splash en index.html. */
const FADE_MS = 240;

const moduleLoadedAt = performance.now();

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Retira el splash de arranque una sola vez. Al terminar se elimina del DOM:
 * la app vive en segundo plano, así que al restaurar la ventana desde la
 * bandeja no debe volver a mostrarse.
 */
export function dismissSplash(): void {
  if (typeof document === "undefined") {
    return;
  }
  const splash = document.getElementById("app-splash");
  if (!splash || splash.classList.contains("is-hidden")) {
    return;
  }

  const reduced = prefersReducedMotion();
  const hide = () => {
    splash.classList.add("is-hidden");
    if (reduced) {
      splash.remove();
      return;
    }
    window.setTimeout(() => splash.remove(), FADE_MS);
  };

  const remaining = MIN_VISIBLE_MS - (performance.now() - moduleLoadedAt);
  if (remaining > 0) {
    window.setTimeout(hide, remaining);
  } else {
    hide();
  }
}
