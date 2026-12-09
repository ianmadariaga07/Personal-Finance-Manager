<div align="center">
  <img src="nexus-web/public/kyrie-room-logo.png" alt="Logo Kyro" width="110" />
  <h1>Kyro - Gestion Patrimonial</h1>
  <p>Aplicacion web de finanzas personales enfocada en liquidez real, subcuentas y transacciones atomicas.</p>

  <p>
    <img src="https://img.shields.io/badge/Angular-21-FF004D?style=flat-square&logo=angular&logoColor=white" alt="Angular 21" />
    <img src="https://img.shields.io/badge/NestJS-11-18181b?style=flat-square&logo=nestjs&logoColor=FF004D" alt="NestJS 11" />
    <img src="https://img.shields.io/badge/TypeScript-5-18181b?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/PostgreSQL-Neon-18181b?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL" />
  </p>

  <p>
    <a href="https://personal-finance-manager-tawny.vercel.app">App en produccion</a>
    ·
    <a href="#motor-contable-y-reglas-de-negocio">Motor contable</a>
    ·
    <a href="#arquitectura-y-componentes">Arquitectura</a>
    ·
    <a href="#modelo-de-datos">Base de datos</a>
    ·
    <a href="#api-rest">API</a>
    ·
    <a href="#pruebas-y-qa">QA</a>
  </p>
</div>

---

## Contenido

1. [Que es Kyro](#que-es-kyro)
2. [Alcance funcional y casos de uso](#alcance-funcional-y-casos-de-uso)
3. [Motor contable y reglas de negocio](#motor-contable-y-reglas-de-negocio)
4. [Arquitectura y componentes](#arquitectura-y-componentes)
5. [Modelo de datos](#modelo-de-datos)
6. [Flujos criticos y seguridad](#flujos-criticos-y-seguridad)
7. [Decisiones tecnicas en produccion](#decisiones-tecnicas-en-produccion)
8. [API REST](#api-rest)
9. [Pruebas y QA](#pruebas-y-qa)
10. [Configuracion y ejecucion local](#configuracion-y-ejecucion-local)

---

## Que es Kyro

Las apps bancarias normales muestran el saldo bruto en cuenta. Cuando pagas con tarjeta de credito, el dinero del banco no baja hasta la fecha de corte y eso crea una ilusion de liquidez: parece que tienes dinero libre cuando ya lo debes.

Kyro corrige eso separando en tiempo real el dinero realmente disponible (`Total Real`), la deuda acumulada (`Deuda TDC`) y el dinero fisico en banco (`Total App`), organizando todo en subcuentas, cajas de inversion y transferencias entre cuentas dentro del sistema.

El repositorio (`Personal-Finance-Manager`) esta armado como monorepo: frontend en `nexus-web`, backend en `nexus-server`, diagramas en `docs/diagramas`, coleccion de Postman en `postman` y pruebas de carga en `k6`.

---

## Alcance funcional y casos de uso

- Acceso y perfil: registro controlado por entorno (`ALLOW_REGISTER`), login con cookie `HttpOnly`, persistencia de sesion al recargar con `F5`, recuperacion de acceso por correo, cambio de credenciales, avatar comprimido en cliente (256x256) y tema claro/oscuro.
- Subcuentas y tarjetas: creacion, renombrado y cierre seguro de subcuentas; tarjeta de debito creada en automatico al registrarse; tramite de tarjeta de credito (`KyroRed`, `KyroGold`, `KyroPlatinium`, `KyroBlack`) con ajuste de limite y directorio de contactos P2P.
- Transacciones y reportes: alta, edicion y anulacion de movimientos con reversion de saldos, transferencias P2P reales a otros usuarios de Kyro, tabla con buscador, filtros combinables, paginacion y comprobante detallado, mas descarga de estado de cuenta en Excel (`.xlsx`).
- Inversiones y analitica: cajas `KyroBoxes` con tasas diferenciadas y congelacion a plazo fijo, analitica de flujo mensual, proporcion debito vs credito, top 5 de gastos y alertas por correo en cada movimiento.

<p align="center">
  <img src="docs/diagramas/05-casos-de-uso.svg" alt="Diagrama de Casos de Uso de Kyro" width="96%" />
</p>

El diagrama agrupa las operaciones en cuatro bloques alrededor de los cuatro actores (`Visitante`, `Usuario Kyro`, `Servicio de Correo` y `Receptor Kyro`). La extension en `Registrar movimiento` indica que un gasto en debito puede convertirse en transferencia P2P si el destino es una tarjeta de debito o CLABE valida de otro usuario, y la inclusion muestra que cada movimiento dispara una alerta por correo en segundo plano.

---

## Motor contable y reglas de negocio

Toda la contabilidad del backend respeta dos invariantes para que las cuentas cuadren al centavo:

> `Total App (Banco) = Total Real (Liquidez Libre) + Deuda TDC`
>
> `Patrimonio Neto = Suma(sub_accounts.realBalance) + Suma(kyro_boxes.balance)`

Reglas aplicadas en cada operacion:

- Ingreso (`INCOME`): suma a `realBalance` de la subcuenta y sincroniza `Total App` en la tarjeta de debito. Cuenta como ingreso en Analitica y en la tabla.
- Gasto en debito y P2P (`EXPENSE`, `isCreditCard: false`): descuenta de `realBalance` y de `Total App`. Si la cuenta o CLABE destino pertenece a otro usuario de Kyro, abona un `INCOME` (`Transferencia Kyro`) al receptor en la misma transaccion SQL. Se bloquean autotransferencias y envios a tarjetas de credito.
- Gasto con tarjeta de credito (`EXPENSE`, `isCreditCard: true`): exige tener una TDC activa y cupo disponible suficiente. Descuenta de inmediato de `realBalance` para apartar el dinero y suma el mismo monto a `creditCardDebt`. Asi `Total App` no cambia porque el banco aun no cobra, pero la liquidez libre baja al instante.
- Pago a tarjeta de credito (`PAYMENT`): valida que el pago no supere la deuda de la subcuenta y reduce `creditCardDebt`. No vuelve a descontar `realBalance` porque ese dinero ya se aparto en la compra; al bajar la deuda, `Total App` refleja la salida real del banco. Se excluye de gastos en Analitica para no duplicar el gasto.
- KyroBoxes: cada usuario tiene una `BoxTurbo` fija (15% base, hasta 17% congelada, limite de $25,000 MXN) y hasta 10 cajas normales (7% base, hasta 9% congeladas). Congelar a 3, 6 o 12 meses suma +0.5%, +1.0% o +2.0% anual; retirar antes del vencimiento aplica una penalizacion del 10%. Los depositos y retiros en cajas se excluyen de ingresos y gastos en Analitica porque son movimientos internos de patrimonio.
- Cierre seguro de subcuentas: el usuario siempre debe conservar al menos una subcuenta activa. Al borrar una subcuenta puede transferir su saldo, deuda e historial a otra subcuenta (patrimonio intacto) o descartarla, opcion bloqueada si tiene `creditCardDebt > 0`.

<p align="center">
  <img src="docs/diagramas/06-motor-contable.svg" alt="Motor Contable de Kyro" width="96%" />
</p>

El diagrama resume como cada operacion impacta `Total Real`, `Total App` y `Deuda TDC`. En un ciclo completo de credito el flujo queda asi:

> 1. Ingreso $10,000 -> `Total App: $10,000` | `Total Real: $10,000` | `Deuda TDC: $0`
> 2. Compra TDC $500 -> `Total App: $10,000` | `Total Real: $9,500` | `Deuda TDC: $500`
> 3. Pago TDC $500 -> `Total App: $9,500` | `Total Real: $9,500` | `Deuda TDC: $0`

---

## Arquitectura y componentes

| Capa | Tecnologias |
| :--- | :--- |
| Frontend (`nexus-web`) | Angular 21 (Standalone + Signals), TypeScript, Tailwind CSS 4, PrimeNG 21, `@vercel/analytics` |
| Backend (`nexus-server`) | NestJS 11, TypeScript, TypeORM 0.3, Passport JWT, Argon2, `class-validator`, ExcelJS, Nodemailer |
| Base de datos | PostgreSQL en Neon Serverless (conexion cifrada con TLS) |
| Despliegue | Vercel (SPA + Reverse Proxy `/api/*`) y Render (API REST) |
| QA y pruebas | Postman (Collection v2.1) y k6 (Smoke, Load y Stress) |

<p align="center">
  <img src="docs/diagramas/02-arquitectura-cloud.svg" alt="Arquitectura y Despliegue Cloud de Kyro" width="96%" />
</p>

En produccion, el cliente web carga la SPA desde Vercel y envia todas las peticiones hacia `/api/*` bajo el mismo dominio. El archivo `nexus-web/vercel.json` actua como reverse proxy hacia Render para que la cookie de sesion sea tratada como first-party por cualquier navegador. Desde Render, NestJS valida cada peticion, persiste datos en Neon sobre TLS y despacha correos mediante Brevo API por el puerto 443 (o SMTP tradicional en entorno local).

<p align="center">
  <img src="docs/diagramas/07-componentes-monorepo.svg" alt="Componentes del Monorepo de Kyro" width="96%" />
</p>

A nivel de codigo, `nexus-web` separa vistas standalone, modales, `authGuard`, `authInterceptor` (`withCredentials: true`) y servicios HTTP reactivos. Por su parte, `nexus-server` divide el negocio en nueve modulos independientes (`auth`, `users`, `sub-accounts`, `transactions`, `cards`, `kyro-boxes`, `contacts`, `reports` y `mail`), todos protegidos por `ValidationPipe` global y comunicados mediante un contrato JSON bajo el prefijo `/api`.

---

## Modelo de datos

<p align="center">
  <img src="docs/diagramas/01-erd-base-de-datos.svg" alt="Diagrama Entidad-Relacion de Kyro" width="96%" />
</p>

El esquema en PostgreSQL consta de seis tablas administradas con TypeORM:

- Entidad raiz: `users` centraliza la propiedad de `cards`, `kyro_boxes`, `contacts` y `sub_accounts` con relaciones `1:N`.
- Libro mayor por apartado: `transactions` cuelga de `sub_accounts` y no directo de `users`. Esto permite calcular saldos por subcuenta y reasignar todo el historial cuando el usuario decide cerrar una subcuenta transfiriendo sus fondos a otra.
- Identificadores y precision: todas las llaves primarias usan UUID v4 para evitar enumeracion de registros (IDOR), y los campos monetarios usan `decimal(10,2)` o `decimal(12,2)` en lugar de punto flotante para evitar errores de redondeo.
- Trazabilidad y rendimiento: `transactionDate` cuenta con indice para acelerar consultas y ordenamiento en tabla, y las tablas principales implementan borrado logico (`deletedAt`) para conservar auditoria financiera.

---

## Flujos criticos y seguridad

### Transacciones ACID y transferencias P2P

<p align="center">
  <img src="docs/diagramas/03-secuencia-transaccion-acid-p2p.svg" alt="Secuencia de Transaccion ACID y P2P" width="96%" />
</p>

Todo movimiento que modifica saldos corre dentro de `dataSource.transaction()`. Si el usuario paga con credito, el backend verifica primero que exista una tarjeta activa y cupo suficiente; despues actualiza `sub_accounts`, inserta el registro en `transactions` y sincroniza las tarjetas con `syncUserCardsFromSubAccounts()`. Si el destino corresponde a una tarjeta de debito o CLABE de otro usuario de Kyro, el abono al receptor y su movimiento `INCOME` ocurren dentro del mismo bloque atomico: si cualquier paso falla, PostgreSQL hace `ROLLBACK` completo. Las alertas por correo se lanzan en segundo plano (`void`) tras el `COMMIT` para no frenar la respuesta `201 Created`.

### Autenticacion, sesion F5 y controles OWASP

<p align="center">
  <img src="docs/diagramas/04-secuencia-auth-seguridad.svg" alt="Secuencia de Autenticacion y Seguridad" width="96%" />
</p>

- Credenciales: las claves se guardan con hash Argon2 y la columna `password` lleva `select: false` en TypeORM para que nunca salga en consultas por accidente.
- Sesion en cookie `HttpOnly`: al iniciar sesion, el servidor emite el JWT en la cookie `access_token` (`HttpOnly`, `Secure` en produccion, vigencia de 24 horas), evitando exposicion del token a scripts en el navegador.
- Persistencia al recargar (`F5`): al refrescar rutas protegidas como `/transactions`, `authGuard` consulta `GET /api/users/me` con la cookie activa para recuperar la sesion; si responde `401`, redirige a `/login`.
- Recuperacion de un solo uso: `POST /api/auth/forgot-password` firma un JWT valido por 15 minutos usando como secreto `JWT_SECRET + hashActual`. Al ejecutar `POST /api/auth/reset-password`, el hash cambia en base de datos y el enlace anterior queda invalidado de forma automatica.
- Cierre de control de acceso (OWASP A01): `POST /api/users` esta bloqueado con `403 Forbidden` para obligar a que todo registro pase por `POST /api/auth/register` (donde se crean cuenta, subcuenta base y tarjeta de debito en una sola transaccion). `GET /api/users` devuelve unicamente el perfil propio y los endpoints `/api/users/:id` verifican que el ID coincida con el usuario autenticado.
- Validacion y reportes: `ValidationPipe` global (`whitelist: true`, `forbidNonWhitelisted: true`) rechaza campos no declarados en DTOs, y `ReportsService` sanitiza valores al generar Excel para prevenir inyeccion de formulas.

---

## Decisiones tecnicas en produccion

Durante el despliegue surgieron restricciones reales de infraestructura y navegadores que se resolvieron a nivel arquitectura:

- Reverse proxy en Vercel para cookies first-party: Chrome, Safari y el modo incognito bloquean cookies de terceros cuando el frontend (`vercel.app`) y el backend (`onrender.com`) viven en dominios distintos, provocando errores `401` despues del login. Al reescribir `/api/:path*` hacia Render desde `nexus-web/vercel.json`, el navegador trata la cookie `HttpOnly` como propia del mismo dominio sin reducir la seguridad.
- Transporte dual de correo por puerto 443: el plan gratuito de Render bloquea los puertos SMTP salientes (`25`, `465` y `587`). `MailService` resuelve esto por variables de entorno: si detecta `BREVO_API_KEY`, envia correos por API HTTPS (puerto `443`) usando `fetch` nativo sin dependencias extra; si no existe la variable, opera por SMTP tradicional en local. Incluye ademas un filtro que omite envios a dominios `@test.com`, `@example.com` y `@kyro.local` durante corridas de QA.
- Consistencia entre Analitica y tabla de movimientos: los depositos/retiros de `KyroBoxes` y los pagos a tarjeta (`PAYMENT`) se excluyen de los totales de ingresos y gastos operativos para no inflar ingresos ni duplicar gastos ya contados en la compra original.
- Almacenamiento de avatares sin dependencias externas: el cliente redimensiona y comprime la imagen a 256x256 antes de enviarla al campo `avatarUrl`, soportando tanto Base64 como URLs externas con limite controlado de payload (`5mb`) en NestJS.

> [!NOTE]
> El backend corre en el plan gratuito de Render. Tras 15 minutos sin trafico la instancia entra en reposo, por lo que la primera peticion puede tardar alrededor de 50 segundos mientras despierta.

---

## API REST

Todos los endpoints viven bajo el prefijo global `/api` y validan entrada con `class-validator`.

<details>
<summary>Ver tabla completa de endpoints (/api)</summary>

| Modulo | Rutas | Acceso | Descripcion |
| :--- | :--- | :---: | :--- |
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `POST /auth/forgot-password`, `POST /auth/reset-password` | Publico | Alta atomica de cuenta, emision/limpieza de cookie JWT y recuperacion de acceso (15 min) |
| Users | `GET /users/me`, `PATCH /users/me/profile`, `PATCH /users/me/credentials`, `GET /users`, `GET/PATCH/DELETE /users/:id` | JWT Cookie | Perfil propio y actualizacion de credenciales; `POST /users` bloqueado con `403` (OWASP A01) |
| SubAccounts | `GET /sub-accounts`, `GET /sub-accounts/:id`, `POST /sub-accounts`, `PATCH /sub-accounts/:id`, `DELETE /sub-accounts/:id` | JWT Cookie | Gestion de apartados; `DELETE` acepta `?targetSubAccountId=` para transferir saldo, deuda e historial |
| Transactions | `GET /transactions`, `GET /transactions/:id`, `POST /transactions`, `PATCH /transactions/:id`, `DELETE /transactions/:id` | JWT Cookie | Motor ACID de ingresos, gastos, pagos TDC y transferencias P2P con reversion al editar o anular |
| Cards | `GET /cards`, `POST /cards/credit`, `PATCH /cards/credit/:id/limit` | JWT Cookie | Consulta de tarjetas sincronizadas, tramite de TDC por nivel y ajuste de limite |
| KyroBoxes | `GET /kyro-boxes`, `POST /kyro-boxes`, `POST /kyro-boxes/:id/deposit`, `POST /kyro-boxes/:id/withdraw`, `PATCH /kyro-boxes/:id/freeze`, `DELETE /kyro-boxes/:id` | JWT Cookie | Manejo de `BoxTurbo` y cajas normales, congelacion a plazo fijo y retiro con calculo de penalizacion |
| Contacts | `GET /contacts`, `POST /contacts`, `DELETE /contacts/:id` | JWT Cookie | Directorio de beneficiarios frecuentes para transferencias |
| Reports | `GET /reports/excel` | JWT Cookie | Descarga de estado de cuenta en `.xlsx` (2 hojas: resumen por subcuenta e historial sanitizado) |

</details>

---

## Pruebas y QA

La calidad del backend se valido con pruebas funcionales automatizadas en Postman y pruebas de rendimiento en k6.

- Postman ([ver coleccion](postman/KyriesRoom%20API.postman_collection.json)): 20 de 20 pruebas aprobadas (`0` fallos) contra produccion en Render. Cubre flujo E2E completo con datos dinamicos (registro, login, recuperacion de acceso, CRUD de subcuentas y transacciones, cierre de sesion) y dos pruebas negativas de seguridad OWASP (`401 Unauthorized` sin cookie y `403 Forbidden` en `POST /api/users`).
- k6 ([ver carpeta k6](k6/)): scripts reproducibles de humo, carga y estres con sus reportes HTML generados en el repositorio.

| Prueba | Script | Escenario | Resultado | Latencia p(95) | Reporte |
| :--- | :--- | :--- | :---: | :---: | :--- |
| Smoke | `k6/smoke-test.js` | 2 VUs durante 30s (`me`, `sub-accounts`, `transactions`, `cards`) | 0% fallos | < 2000 ms | [smoke-report.html](k6/smoke-report.html) |
| Carga Login | `k6/login-load.js` | Rampa hasta 20 VUs en `POST /api/auth/login` | 398 iteraciones / 796 checks OK (0% fallos) | 280.1 ms | [login-report.html](k6/login-report.html) |
| Estres Tx | `k6/transactions-stress.js` | Escalado hasta 25 VUs en `POST` y `GET /api/transactions` | 231 iteraciones / 462 checks OK (0% fallos) | 6.34 s | [transactions-report.html](k6/transactions-report.html) |

---

## Configuracion y ejecucion local

Requisitos: Node.js 18 o superior y una instancia de PostgreSQL (puede ser Neon o un contenedor local con `nexus-server/docker-compose.yml`).

<details>
<summary>Ver variables de entorno (nexus-server/.env)</summary>

| Variable | Uso |
| :--- | :--- |
| `DATABASE_URL` | Cadena de conexion PostgreSQL (con `sslmode=require` en Neon) |
| `JWT_SECRET` | Llave secreta para firmar tokens de sesion y recuperacion |
| `FRONTEND_URL` | Origen permitido por CORS (`http://localhost:4200` en local o URL de Vercel en prod) |
| `ALLOW_REGISTER` | Habilita (`true`) o deshabilita (`false`) el registro publico en `/api/auth/register` |
| `NODE_ENV` | `development` en local o `production` en Render (activa cookie `Secure` y `SameSite: none`) |
| `PORT` | Puerto del servidor NestJS (por defecto `3000`) |
| `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` | Opcionales; si `BREVO_API_KEY` existe, activa envio de correo por Brevo API HTTPS (443) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Configuracion SMTP para entorno local cuando no se usa Brevo |

</details>

Pasos para correr el proyecto en local:
1. Clonar el repositorio y entrar a la carpeta raiz: `git clone https://github.com/ianmadariaga07/Personal-Finance-Manager.git`
2. Levantar el backend desde `nexus-server`: configura tu `.env`, instala dependencias con `npm install` y arranca con `npm run start:dev` (escucha en `http://localhost:3000/api`). Si quieres PostgreSQL local con Docker, corre antes `docker compose up -d` dentro de `nexus-server`.
3. Levantar el frontend desde `nexus-web` en otra terminal: ejecuta `npm install` y despues `npm start` (abre en `http://localhost:4200`).
4. Ejecutar pruebas de carga (opcional, con k6 instalado): corre `k6 run k6/smoke-test.js`, `k6 run k6/login-load.js` o `k6 run k6/transactions-stress.js` desde la raiz del repo.

---

## Equipo

Proyecto desarrollado para la carrera de Ingenieria en Computacion - UNAM FES Aragon (2026).

- ALANIS FLORES OMAR ANDRES
- CASTRO CRUZ ARIADNA MICHELLE
- MAYA BAUTISTA ALAN ROMAN 
- TRANQUILINO MADARIAGA IAN ALEXANDER 
