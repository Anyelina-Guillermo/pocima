# Pócima

Cuentas, movimientos, presupuestos, deudas y metas. PWA instalable,
presupuesto cero: GitHub Pages (código) + Firebase (cuenta y datos privados).
Funciona sin internet tras la primera carga; sincroniza al volver la conexión.

> El código de este repo es público. Tus datos **no**: viven en Firestore bajo
> tu usuario, protegidos por inicio de sesión y `firestore.rules`.
> Nunca subas a este repo un respaldo `.json` con tus datos.

## Despliegue (una sola vez)

### 1. GitHub Pages
1. Crea un repo público nuevo llamado exactamente `pocima` en la cuenta
   `Anyelina-Guillermo` de GitHub. Si ese nombre no estuviera disponible,
   prueba en este orden: `mipocima`, `pocima-app` (la URL cambia igual).
2. Sube a la raíz del repo (no la carpeta) estos archivos:
   `index.html`, `app.js`, `app.css`, `pocima-icons.js`,
   `manifest.webmanifest`, `sw.js`, `firebase-config.js`,
   `firestore.rules`, `firebase.json`, `.nojekyll`, `.gitignore`,
   `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`,
   `apple-touch-icon.png`, `fonts/OFL.txt` y este README.
   Poppins ya va embebida en `app.css` (los `fonts/*.woff2` no hacen
   falta en el repo). No subas la subcarpeta `pocima-pwa/` si aparece
   dentro de esta carpeta: es una copia vieja.
3. En el repo: **Settings → Pages → Build and deployment → Deploy from a
   branch → `main` / `(root)` → Save**.
4. La app queda en **https://anyelina-guillermo.github.io/pocima/**
   (corta y fácil de recordar). El manifest usa rutas relativas
   (`start_url: "."`, `scope: "./"`), así funciona bajo `/pocima/`
   y también bajo las alternativas.

### 2. Firebase (gratis, plan Spark)
1. En <https://console.firebase.google.com> crea un proyecto nuevo.
2. **Authentication → Sign-in method → Correo electrónico/Contraseña →
   Activar**.
3. **Firestore Database → Crear base de datos** (modo producción, la región
   más cercana). En la pestaña **Reglas**, pega el contenido de
   `firestore.rules` y publica.
4. **Configuración del proyecto (engranaje) → Tus apps → Web `</>`** registra
   la app y copia los valores de `firebaseConfig` en `firebase-config.js`
   (reemplaza cada `PEGAR_...`). Sube ese cambio al repo.
5. **Authentication → Settings → Authorized domains → Add domain**:
   `anyelina-guillermo.github.io`.

La `apiKey` web solo identifica el proyecto; no es una contraseña. La
privacidad la dan el inicio de sesión y las reglas: cada usuario solo puede
leer y escribir `users/{su-uid}`.

### 3. Primera entrada e instalación
1. Abre **https://anyelina-guillermo.github.io/pocima/** en Chrome (Android).
2. En **Cofres → Cuenta y sincronización** crea tu cuenta (correo y
   contraseña) o inicia sesión.
3. Importa tu respaldo desde **Cofres → Respaldo → Importar** (o empieza en
   blanco). Al importar, todo se sincroniza a tu Firestore privado.
4. Menú de Chrome → **Instalar app**. Ábrela una vez con internet, ciérrala,
   pon modo avión y vuelve a abrirla: debe mostrar tus saldos y dejarte
   registrar movimientos; al volver internet se sincroniza sin duplicar.

## Notas
- Sin Firebase configurado, Pócima funciona en modo local y avisa que falta
  conectar Firebase.
- El Hechizo lector lee PDF (PDF.js) y foto/captura (OCR) en el teléfono;
  el archivo no se guarda y siempre revisas la vista previa antes de guardar.
  La primera lectura necesita internet para bajar las librerías; después
  quedan en caché.
- El balance AFI se actualiza con el valor cuota oficial de AFI Universal
  cuando hay conexión; si no, conserva el último confirmado.
- Respaldo: exportar/importar JSON compatible entre esta PWA y la app de Muse.

## Sincronización (incremental, solo el cambio)

- Firestore por registro: `users/{uid}/accounts/{id}`, `movements/{id}`,
  `categories/{id}`, `recurrents/{id}`, `goals/{id}`, `debts/{id}` y
  `meta/settings`. Editar un movimiento, cuenta, categoría, recurrente, meta
  o deuda escribe **solo ese documento**; nunca se resube todo el estado.
  Importar un respaldo es el único lote y queda marcado como importación en
  `meta/settings`; importar el mismo respaldo otra vez no reescribe nada.
- Cola offline persistente en IndexedDB (con copia en localStorage para abrir
  en frío): cada operación lleva `clientRef` + versión del registro, así
  reintentar no duplica y si la app se cierra a mitad, al volver reanuda.
- Borrados con tombstone (`deletedAt` + `version`): sincronizan y no
  resucitan por una sesión vieja. Deshacer restaura el mismo registro.
- Conflicto: gana el cambio más reciente (`updatedAt` + `version` por
  registro); el servidor confirma con `serverTimestamp` y la bajada es por
  cursor, solo lo cambiado.
- Estados cortos en Cofres: **Pendiente / Sincronizado / Error de
  sincronización**, con botón Reintentar.
