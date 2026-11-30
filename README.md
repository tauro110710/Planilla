# Planilla Art.177

**Planilla Art.177** es una aplicación de escritorio para el Control de Entradas y Salidas de Inventarios conforme al Artículo 177 del Reglamento de la Ley de ISLR.

## Instalación de escritorio (Windows)

Descargue y ejecute `Planilla-Art177-Setup-vX.Y.Z.exe`. El instalador crea los accesos directos de escritorio y del menú Inicio. La aplicación abre en su propia ventana y levanta el servidor exclusivamente en `127.0.0.1`; no requiere Vercel ni una base de datos remota.

## Datos y privacidad

- **SQLite local exclusivamente**: en Windows, la base se guarda en `%APPDATA%\Planilla Art.177\planilla177.sqlite3`.
- En ejecución directa con Bun, la ruta predeterminada es `~/.planilla177/planilla177.sqlite3` (o `PLANILLA_DATA_DIR` si se configura).
- La primera ejecución de escritorio migra automáticamente la base anterior `~/.planilla177/planilla177.sqlite3`, incluidos sus archivos WAL/SHM si existen.
- El servidor escucha únicamente en `127.0.0.1`, no expone la aplicación a la red local.
- No usa localStorage ni IndexedDB como fuente de datos operativa.
- No contiene catálogo de inventario de demostración ni planilla de muestra.
- El ingreso de datos es manual; no incorpora OCR ni procesamiento de imágenes con IA.
- No se transmiten datos operativos a servicios remotos.

## Desarrollo

Requiere Bun 1.4.5 y Windows para construir el instalador de Windows. SQLite se ejecuta con el motor integrado `bun:sqlite`, sin módulos nativos externos.

```bash
bun install
bun run dev
```

Para generar localmente el instalador NSIS de Windows, primero compile la interfaz y copie el ejecutable de Bun a `runtime/bun.exe`; luego ejecute:

```bash
bun run build
bun run build:installer
```

GitHub Actions realiza estos pasos automáticamente y publica el instalador `.exe` como artefacto de la ejecución.

La primera visita presenta la configuración inicial: crear el primer usuario administrador (contraseña mínima de 10 caracteres). El inicio de sesión se valida contra SQLite y la contraseña se almacena usando scrypt.

## Prueba local y licencia

- La prueba de 5 días comienza al crear el primer administrador.
- El estado y vencimiento se conservan en SQLite.
- Al vencer la prueba se bloquean las API operativas y se muestra el botón **VER PLANES** al CRM SICOVEN.
- El enlace comercial apunta al CRM: https://crm-sicoven.vercel.app/
