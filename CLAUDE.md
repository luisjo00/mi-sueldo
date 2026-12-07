# Mi Sueldo

App web para que un adulto (el administrador) les pague un sueldo a unos niños por sus tareas y les
enseñe finanzas: diezmo, ahorro, metas, interés y retiros. Cada niño entra con su PIN y ve solo su cuenta.

- Publicada en GitHub Pages: https://luisjo00.github.io/mi-sueldo/ (repo **público** `luisjo00/mi-sueldo`, rama `main`).
- Datos en Supabase (proyecto `mi-sueldo`). Todo pasa por funciones `ms_*` de `supabase/instalar.sql`.
- Sin dependencias ni compilación: HTML, CSS y JS sueltos.

## Archivos

| Archivo | Qué hace |
|---|---|
| `index.html` | Página; trae la política de contenido (CSP). |
| `js/logic.js` | Reglas y cálculos sin pantalla (pagos, diezmo, fotos, logros, resúmenes). Se prueba con Node. |
| `js/store.js` | Conexión con Supabase: dispositivo de confianza, sesión con token, llamadas `ms_*`. |
| `js/app.js` | Pantallas y eventos. |
| `js/config.js` | URL y clave **pública** (publishable) de Supabase. Nunca la secreta. |
| `supabase/instalar.sql` | Tablas, funciones y permisos. Se puede volver a ejecutar sin perder datos. |
| `semilla.json` | Nombres y montos iniciales de los niños. **En .gitignore: nunca se sube.** |
| `pruebas/` | Pruebas con un Postgres en memoria (PGlite) y una nube simulada. |
| `.github/workflows/mantener-activa.yml` | Consulta la base cada 2 días para que Supabase gratis no la pause. |

## Reglas de dinero (decididas con el administrador)

- Diezmo 10% de todo lo ganado (bonos incluidos). **Se entrega en efectivo al niño**, que lo lleva a la iglesia:
  "en mano" = diezmo + para gastar. El ahorro queda guardado por el administrador.
- Cada niño decide cuánto ahorra (hay un ahorro sugerido); puede pedir retiros que el administrador aprueba.
- **Tareas por foto desde 2026-11-30** (`FOTOS_DESDE`): lunes a sábado; cada tarea de cada día vale
  sueldo ÷ días hábiles del periodo (6 por semana, 24 en pago de 4 semanas) ÷ número de tareas, por el
  porcentaje con que se califica. Día sin foto = 0%. Los periodos anteriores se pagan marcando tareas.
- Tareas extra: valor propio × porcentaje; desaparecen al pagarse. Bonos y multas entran en el próximo
  pago; una multa nunca deja el pago bajo cero (lo que sobra se pierde).
- Interés mensual sobre el ahorro (2% por defecto, configurable). Logros y rachas son solo medallas.
- El control de si el diezmo se entregó en la iglesia se descartó a propósito.

## Seguridad

- Nadie lee las tablas: RLS sin permisos; la app (rol `anon`) solo ejecuta las funciones con `grant` al final del SQL.
- Dispositivo nuevo → código de familia → PIN → token de sesión guardado en el dispositivo. La del admin **no vence sola**
  (lo pidió él el 6-dic-2026; antes eran 30 min); se cierra con Salir, cambio de PIN/código o "cerrar en los demás".
  La de un niño vence a los 30 días sin uso.
- PIN del administrador de 6 números; de los niños, 4 a 6. Bloqueo progresivo: 15 min, 1 h, 4 h.
- Fotos: solo con la cámara en vivo (`getUserMedia`, sin selector de archivos); el servidor pone fecha y hora;
  se borran a los 14 días, la calificación queda. Copia diaria de los datos en `ms_historial` (90 días).
- Recuperar el acceso del administrador: recetas al comienzo de `supabase/instalar.sql`.

## Trampas conocidas

- **Supabase activa `safeupdate`** en las llamadas de la app: todo `DELETE`/`UPDATE` dentro de una función
  necesita `WHERE` (aunque sea `where true`) o falla con 400. La base de prueba PGlite **no** lo detecta.
- El SQL Editor de Supabase avisa "destructive operations" porque el script hace `drop function` de versiones
  viejas; no borra datos.
- El repo es público: nada de nombres, montos ni datos de los niños en el código o las pruebas.

## Cómo publicar un cambio

1. Si cambia el SQL: ejecutar `supabase/instalar.sql` en el SQL Editor **antes** de publicar el cliente.
2. `git push` a `main`; GitHub Pages tarda ~1 minuto.

## Pruebas

```powershell
cd pruebas; npm install
node probar-seguridad.mjs   # permisos, sesiones, bloqueos, código de familia
node probar-fotos.mjs       # fotos, calificaciones y pago por foto
node nube-simulada.mjs      # sirve la app en http://localhost:5174 con una nube de mentira
```

`/_prueba?sql=...` en la nube simulada ejecuta SQL como dueño (por ejemplo, para fijar `ms_hoy()` en un lunes).
