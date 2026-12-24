---
name: Datos de prueba
description: Montar una bóveda demo coherente y desechable para probar Study Planner a fondo (tareas, horario, exámenes, notas, estudio, repaso y estadísticas); usar al necesitar datos de ejemplo para testear o visualizar una función sin tocar la bóveda real.
---

# Datos de prueba — bóveda demo coherente

Propósito: generar una bóveda SQLite válida, con datos relacionados entre sí y
fechados alrededor de hoy, para recorrer cada herramienta de la app con
profundidad. **Solo para testeo**: el script nunca toca la bóveda real.

## Seguridad

- Destino por defecto: `<temp>/study-planner-demo-vault`, fuera del workspace
  (requisito de `validate_root`).
- El script escribe un marcador `.study-planner-demo` en el destino. Si existe
  una base ahí sin marcador, **aborta sin tocar nada**.
- `--reset` solo borra `omega/` y `longlife/` cuando el marcador existe. Nunca
  un directorio arbitrario.

## Uso

```bash
node .agents/skills/datos-de-prueba/scripts/seed-demo-vault.mjs
node .agents/skills/datos-de-prueba/scripts/seed-demo-vault.mjs "C:/ruta/demo-vault"
node .agents/skills/datos-de-prueba/scripts/seed-demo-vault.mjs "C:/ruta/demo-vault" --reset
```

Después: abrir la app → **Bóveda** → **Elegir carpeta** → seleccionar el destino.
La bóveda solo se puede abrir desde la app de escritorio (`npm run tauri dev` o el
binario instalado): en modo navegador no hay acceso a disco.
El script imprime la ruta final y el resumen de filas sembradas.

## Qué siembra (una entrada por herramienta)

| Herramienta | Datos coherentes |
| :--- | :--- |
| Estructura académica | 1 año, 1 término vigente, 4 materias con código, docente, aula, créditos y asistencia mínima |
| Horario | 6 franjas (incluye una quincenal con rotación A/B), rotación `weekly_ab`, 2 feriados, 3 excepciones (cancelada, movida, extra) y asistencia de las últimas 4 semanas |
| Calendario | Exámenes, tareas, clases y repasos con fechas pasadas y futuras alrededor de hoy |
| Tareas | 16 tareas con subtareas, recurrencia semanal, 4 etiquetas, estados y prioridades variadas, y 2 filtros guardados |
| Exámenes | 6 exámenes (aprobado, desaprobado, pendientes) con pesos y resultados; temas vinculados |
| Temas | Jerarquía de temas y subtemas por materia |
| Notas | 4 escalas y categorías ponderadas (con descarte), 14 entradas y entradas vinculadas a exámenes |
| Estudiar | 22 sesiones repartidas en el último mes con modos Pomodoro/libre/repaso, interrupciones y notas |
| Fortalezas | 13 autoevaluaciones, 2 overrides manuales y 6 ítems SM-2 con vencimientos pasados y futuros |
| Notas de texto | 4 notas vinculadas a materias/temas (con FTS) |
| Plan de estudios | 2 ciclos con materias aprobadas y pendientes |
| Hoy / Estadísticas | Todo lo anterior alimenta la próxima clase, pendientes, rachas, materias débiles y próximos repasos |

## Cómo extenderlo

El script tiene las definiciones de datos al inicio de `seedDemo()`
(`subjectDefs`, `slotDefs`, `examDefs`, `taskDefs`, …). Para añadir un caso,
agregarlo a la lista correspondiente; las relaciones se resuelven por nombre
(materia, tema, examen) con mapas. Los IDs son UUIDv7 generados en el momento y
las fechas son relativas a hoy, así que la demo siempre queda vigente.

## Verificación

- El script termina con `PRAGMA integrity_check` (`ok`) y
  `PRAGMA foreign_key_check` vacío; si algo falla, sale con código distinto de 0.
- `npm test` y `npm run build` no dependen de la demo.
- Al abrir la bóveda, la app migra/verifica el esquema (ya sembrado en v4) y
  crea su snapshot diario en `longlife/`.
