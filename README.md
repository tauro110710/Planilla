# Planilla 177 SENIAT

Aplicación local para el Control de Entradas y Salidas de Inventarios (Art. 177 Reglamento ISLR).

## Datos y privacidad
- **SQLite local exclusivamente**: base `planilla177.sqlite3` ubicada en `~/.planilla177` (o `PLANILLA_DATA_DIR` si se configura).
- El servidor escucha únicamente en `127.0.0.1`, no expone la aplicación a la red local.
- No usa localStorage ni IndexedDB como fuente de datos operativa.
- No contiene catálogo de inventario de demostración ni planilla de muestra.
- Las imágenes OCR se envían al servicio Gemini únicamente al solicitar extracción y no son parte de los datos SQLite.
- Telemetría prevista debe excluir RIF, empresa, inventario, filas de planilla, documentos e imágenes; no está habilitada la transmisión remota en esta etapa.

## Instalación / desarrollo
Requiere Node.js compatible con Vite 8 y dependencias nativas de SQLite.

```bash
bun install
bun run dev
```

La primera visita presenta configuración inicial: crear el primer usuario administrador (contraseña mínimo 10 caracteres). Solo puede ejecutarse mientras no exista usuario. Inicio de sesión se valida contra SQLite; la contraseña se almacena usando scrypt.

## Prueba local
- La prueba de 5 días comienza al crear el primer administrador.
- El estado y vencimiento se conservan en SQLite.
- Al vencer la prueba se bloquean las API operativas y se muestra el botón **VER PLANES** al CRM SICOVEN.
- El enlace comercial apunta al CRM: https://crm-sicoven.vercel.app/

## Estado de esta rama
La migración a SQLite y la nueva autenticación están en proceso. No se considera lista para producción hasta completar integración, regenerar bun.lock, pruebas de build, verificación de persistencia, recuperación de backups y revisión de seguridad.
