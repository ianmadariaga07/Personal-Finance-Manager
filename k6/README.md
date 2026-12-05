# Pruebas de Carga y Estrés con k6 — KyriesRoom API

Este directorio contiene los scripts de pruebas de rendimiento para el backend en NestJS (`nexus-server`).

## Requisitos previos
1. Tener instalado [k6](https://k6.io/docs/get-started/installation/).
2. Tener levantada la base de datos PostgreSQL y el servidor backend corriendo en `http://localhost:3000/api`.

## Ejecución de las pruebas

### 1. Prueba de carga en Login (`login-load.js`)
Evalúa el comportamiento del endpoint `POST /api/auth/login` ante múltiples inicios de sesión simultáneos:

```bash
k6 run k6/login-load.js