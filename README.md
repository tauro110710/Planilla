# Planilla Art.177

**Planilla Art.177** es una aplicación de escritorio para el Control de Entradas y Salidas de Inventarios conforme al Artículo 177 del Reglamento de la Ley de ISLR.

## Instalación de escritorio (Windows)

Descargue y ejecute `Planilla-Art177-Setup-vX.Y.Z.exe`. El instalador crea los accesos directos de escritorio y del menú Inicio. La aplicación es autónoma: Electron incluye su propio runtime Node.js y el backend local, sin requerir Node.js, Bun, un servidor externo ni una conexión a Internet para las operaciones locales.

## Arquitectura local

- **Backend integrado en Electron Main**: autenticación, sesiones, lógica de acceso y servicios de datos se ejecutan en el proceso principal.
- **SQLite integrado (`node:sqlite`)**: la aplicación usa SQLite del runtime Node.js incluido con Electron; no instala un motor o módulo SQLite aparte.
- **IPC restringido**: React se comunica con servicios de Main mediante un puente `preload` con `contextIsolation`, `nodeIntegration: false` y validación del origen de IPC.
- **Datos persistentes**: en Windows, la base se guarda en `%APPDATA%\\Planilla Art.177\\planilla177.sqlite3`.
- **Migración de datos previos**: la primera ejecución migra la base de `~/.planilla177/planilla177.sqlite3` (y el WAL cuando existe) si aún no hay una base nueva.
- **Respaldos**: se verifica `PRAGMA integrity_check` y se permite guardar una copia SQLite con el diálogo del sistema.
- No usa localStorage ni IndexedDB como fuente operativa de datos.
- No contiene catálogo de inventario de demostración ni planilla de muestra.
- El ingreso de datos es manual; no incorpora OCR ni procesamiento de imágenes con IA.
- Los datos operativos permanecen locales; el módulo de licencias se conecta al CRM SICOVEN.

## Desarrollo

Requiere Bun 1.4.5. El desarrollo de escritorio ejecuta Vite y Electron en paralelo:

```bash
bun install
bun run dev
```

Para generar el instalador NSIS de Windows:

```bash
bun run build
bun run build:installer
```

GitHub Actions valida TypeScript, compila la interfaz, prueba SQLite desde el Node integrado en Electron y empaqueta el instalador de Windows.

La primera configuración permite crear el administrador (contraseña mínima de 10 caracteres). Las credenciales se validan contra SQLite y la contraseña se almacena usando scrypt.

## Prueba y licencia

El estado de prueba/licencia se conserva localmente y se valida a través del módulo de licenciamiento. Al vencer la prueba, se bloquean los datos operativos, se mantiene disponible el respaldo y se muestra la opción **VER PLANES** para el CRM SICOVEN.

https://crm-sicoven.vercel.app/
