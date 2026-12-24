/**
 * Backend demo en memoria para el servidor web de desarrollo.
 *
 * Con `?demo=1` en la URL se instalan los internals de Tauri con las utilidades
 * oficiales de mock (`mockIPC`/`mockWindows`) antes de que se evalúe `ipc.ts`:
 * así `runningInTauri` es verdadero y todos los `invoke()` existentes llegan a
 * `handlers`, sin tocar las vistas. Solo existe en desarrollo
 * (`import.meta.env.DEV`); en producción no se ejecuta.
 */
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";

const params = new URLSearchParams(window.location.search);

if (import.meta.env.DEV && params.has("demo")) {
  mockWindows("main");
  mockIPC(
    async (cmd, args) => {
      const { handleDemoCommand } = await import("./handlers");
      return handleDemoCommand(cmd, (args ?? {}) as Record<string, unknown>);
    },
    { shouldMockEvents: true },
  );
}
