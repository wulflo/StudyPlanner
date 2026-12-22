# Flathub (build desde fuente)

Material para enviar Study Planner a [Flathub](https://flathub.org), que exige
**compilar desde fuente**.

## Archivos

| Archivo | Rol |
| :--- | :--- |
| `io.github.wulflo.StudyPlanner.yml` | Manifest de Flathub (`type: dir` para CI; en el envío se cambia por el tag git). |
| `io.github.wulflo.StudyPlanner.desktop` | Entrada de escritorio instalada con el App ID. |
| `io.github.wulflo.StudyPlanner.metainfo.xml` | Metadatos AppStream (nombre, descripción, licencia, releases). |
| `flathub.json` | Arquitecturas: solo `x86_64`. |

`node-sources.json` y `cargo-sources.json` los genera el workflow de validación
y deberán commitearse en el envío real. El lock de Cargo está en la raíz porque
`src-tauri` es miembro de un workspace.

## Validación en CI

`.github/workflows/flatpak-source.yml` construye este manifest en el contenedor
de Flathub (GNOME 51), pasa `flatpak-builder-lint` y sube el bundle como
artefacto.

## Pendiente antes de enviar

1. **Captura real de la interfaz**: el metainfo usa el logo como captura provisional
   (el linter exige una); reemplazarla por una captura de la app.
2. Commitear `node-sources.json` y `cargo-sources.json` (el workflow los regenera).
3. `npm run flatpak:submission` genera `packaging/flatpak/submission/` con el tag
   actual y `x-checker-data`: Flathub abrirá solo el PR de cada versión nueva.
4. Abrir el PR en `flathub/flathub` contra la rama `new-pr` (título
   `Add io.github.wulflo.StudyPlanner`). La política de IA de Flathub exige que
   el PR, su descripción y las respuestas a los revisores los escriba el autor.
