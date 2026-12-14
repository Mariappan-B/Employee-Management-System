# Employee Management System

A full-stack Employee Management System built with React + Vite, Node.js + Express and MySQL 8. It includes secure role-based access control (RBAC), account administration, audit logging and a read-only employee directory for standard users.

The application deliberately keeps the original database and the existing employee data. Security is enforced by the API; the frontend only hides controls as a usability layer.

---

## 1. Features

### Accounts and authentication
- Public registration creates **USER** accounts only. The `role` field is not accepted from public sign-up.
- Passwords hashed with **bcrypt** (cost 12 by default).
- Session token signed with **HS256 JWT** and stored in an **HttpOnly** cookie. The role and status are read from MySQL on every request, never trusted from the token.
- `token_version` invalidates all existing sessions after a password change or reset.
- Account statuses: `ACTIVE`, `INACTIVE`, `LOCKED`.
- Temporary lockout after repeated failed sign-ins (`LOGIN_MAX_ATTEMPTS`, `LOGIN_LOCK_MINUTES`).
- Forgot/reset password flow with single-use, hashed, expiring tokens.
- Public registration can be disabled by an administrator.

### Roles and permissions
| Capability | ADMIN | USER |
|---|---|---|
| Sign in, view own account | yes | yes |
| Edit own name / password | yes | yes |
| View employee directory | all records | own linked record, or all records read-only when enabled |
| Create / update / delete employees | yes | no |
| Create / edit users | yes | no |
| Change role / status | yes | no |
| Reset another user's password | yes | no |
| View audit logs | yes | no |
| Change system settings | yes | no |

Safety rules:
- An administrator cannot change their own role or status.
- The last **active** administrator cannot be deactivated or demoted (transactional `SELECT ... FOR UPDATE` guard).
- A USER cannot access administrative APIs even if the frontend is bypassed.

### Employee directory
- Search by name, email or job title; filter by department and status; paginated.
- ADMIN: full read/write.
- USER: read-only. Controlled by the `employee_visibility` setting:
  - `own` (default, least privilege): only the employee record linked to their account.
  - `all`: the whole directory, still read-only.
- Employee records can be linked to an account through `employees.user_id`. The migration backfills links by matching email.

### Audit logging
- Append-only `audit_logs` table covering:
  - registration, login success/failure, logout
  - password reset requested/completed, password changed
  - admin user create/update/role/status/password reset
  - employee create/update/delete
  - system settings changes
  - administrator bootstrap
- Admin-only, paginated, filterable by action, actor, and date.
- Sensitive keys (`password`, `token`, `authorization`, etc.) are redacted before storage. Passwords and JWTs are never logged.

### Security controls
- Helmet security headers, `x-powered-by` disabled.
- CORS restricted to configured `CLIENT_ORIGIN` values with credentials.
- Double-submit CSRF protection (`ems_csrf` cookie + `X-CSRF-Token` header) plus an Origin allowlist for state-changing requests.
- Rate limiting for the API, login, registration and password reset.
- Strict request body limit (`100kb` by default) and JSON parse error handling.
- Centralized error envelope with request IDs; no SQL or stack traces in responses.
- Parameterized SQL everywhere, LIKE wildcard escaping, sort allowlists, numeric pagination clamps.
- Strong password policy (10–72 bytes, uppercase, lowercase, number, symbol, no spaces, common-password and identity checks).
- Environment validation at startup: missing/short/example JWT secrets abort the process.

---

## 2. Requirements

- Node.js 20+ (verified with Node 24.17.0)
- npm 10+ (verified with npm 11.13.0)
- MySQL 8+ (verified with MySQL 8.0 on Windows)
- Windows PowerShell 5.1+ or PowerShell 7+

---

## 3. Project structure

```
employee-management-system/
├─ backend/
│  ├─ scripts/
│  │  ├─ lib/migrate.js          # database + migration runner
│  │  ├─ migrate.js              # npm run migrate
│  │  └─ bootstrap-admin.js      # npm run bootstrap:admin
│  ├─ src/
│  │  ├─ config/                 # validated env, MySQL pool, transactions
│  │  ├─ middleware/             # auth, CSRF, rate limit, validation, errors
│  │  ├─ routes/                 # auth, profile, users, employees, dashboard, audit, settings
│  │  ├─ services/               # audit, settings, users, employee access, user management
│  │  ├─ utils/                  # password, tokens, cookies, pagination, SQL, response
│  │  ├─ validators/
│  │  ├─ app.js
│  │  └─ server.js
│  └─ tests/                     # node:test integration suite
├─ database/
│  ├─ schema.sql                 # fresh-install schema
│  └─ migrations/001_rbac_and_security.sql
├─ frontend/
│  └─ src/
│     ├─ api/client.js           # axios + CSRF + error handling
│     ├─ components/             # layout, route guard, modals
│     ├─ context/AuthContext.jsx
│     ├─ pages/                  # dashboard, employees, profile, admin pages, auth pages
│     └─ utils/format.js
└─ README.md
```

---

## 4. Quick start (Windows PowerShell)

### 4.1 Install dependencies

```powershell
cd D:\employee-management-system\backend
npm install

cd D:\employee-management-system\frontend
npm install
```

### 4.2 Configure the backend

```powershell
cd D:\employee-management-system\backend
Copy-Item .env.example .env
notepad .env
```

At minimum set `DB_PASSWORD` and replace `JWT_SECRET`. Generate a strong secret:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

A valid local `.env`:

```env
PORT=5000
NODE_ENV=development
CLIENT_ORIGIN=http://localhost:5173
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=employee_management
JWT_SECRET=<generated 64+ character secret>
JWT_EXPIRES_IN=1h
COOKIE_SECURE=false
COOKIE_SAME_SITE=lax
```

All supported variables are documented in `backend/.env.example`.

### 4.3 Create or migrate the database

Fresh installation (creates the database, schema and migrations):

```powershell
cd D:\employee-management-system\backend
npm run migrate
```

Existing installation (non-destructive):

```powershell
cd D:\employee-management-system\backend
npm run migrate
```

The runner:
1. creates the database if missing;
2. applies `database/schema.sql` only when the base tables are absent;
3. applies each file in `database/migrations` once and records it in `schema_migrations`;
4. never drops tables, columns or rows.

You can also run the SQL manually:

```powershell
$env:MYSQL_PWD = "your_mysql_password"
& "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -u root -h localhost -D employee_management -e "source database/migrations/001_rbac_and_security.sql"
Remove-Item Env:MYSQL_PWD
```

### 4.4 Create/promote the first administrator

Public registration only creates USER accounts, so use the bootstrap CLI:

```powershell
cd D:\employee-management-system\backend
npm run bootstrap:admin -- --email admin@example.com
```

It prompts for a display name and a hidden password. To promote an existing account (for example the existing user) without changing the password, run the same command with that account's email and answer `N` when asked to set a new password.

Other options:

```powershell
# Non-interactive password through stdin (the value is not echoed)
"Your!Str0ngPass#2026" | npm run bootstrap:admin -- --email admin@example.com --name "Site Admin" --password-stdin

# Add another administrator when one already exists
npm run bootstrap:admin -- --email second.admin@example.com --allow-additional

# Help
npm run bootstrap:admin -- --help
```

The command is idempotent. It never prints or stores a plaintext password, and it refuses weak passwords. Use `--allow-additional` only when you intentionally want more than one active administrator.

### 4.5 Start the application

Terminal 1:

```powershell
cd D:\employee-management-system\backend
npm run dev
```

Terminal 2:

```powershell
cd D:\employee-management-system\frontend
npm run dev
```

- Frontend: http://localhost:5173
- API health: http://localhost:5000/api/health

Production-style start:

```powershell
cd D:\employee-management-system\backend
npm start
```

---

## 5. Environment variables

### Backend (see `backend/.env.example`)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `5000` | API listen port |
| `NODE_ENV` | `development` | `development`, `test`, `production` |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Comma-separated allowed frontend origins |
| `TRUST_PROXY` | `0` | Express trust-proxy hops (set `1` behind one proxy) |
| `REQUEST_BODY_LIMIT` | `100kb` | JSON body limit |
| `DB_HOST` / `DB_PORT` | `localhost` / `3306` | MySQL connection |
| `DB_USER` / `DB_PASSWORD` | `root` / empty | MySQL credentials |
| `DB_NAME` | `employee_management` | Database name |
| `DB_CONNECTION_LIMIT` | `10` | Pool size |
| `JWT_SECRET` | none (required) | HS256 signing secret, 32+ chars, example values rejected |
| `JWT_EXPIRES_IN` | `1h` | Session/token lifetime |
| `JWT_ISSUER` / `JWT_AUDIENCE` | API/client names | Token claims |
| `COOKIE_NAME` | `ems_token` | HttpOnly auth cookie |
| `COOKIE_SECURE` | `true` in production | Secure cookie flag |
| `COOKIE_SAME_SITE` | `lax` | `lax`, `strict`, `none` |
| `COOKIE_DOMAIN` | empty | Optional cookie domain |
| `CSRF_COOKIE_NAME` | `ems_csrf` | Non-HttpOnly double-submit cookie |
| `CSRF_HEADER_NAME` | `x-csrf-token` | Required request header |
| `BCRYPT_ROUNDS` | `12` | Hash cost (4–15) |
| `LOGIN_MAX_ATTEMPTS` | `5` | Failures before temporary lock |
| `LOGIN_LOCK_MINUTES` | `15` | Lock duration |
| `PASSWORD_RESET_TTL_MINUTES` | `30` | Reset token lifetime |
| `DEV_EXPOSE_RESET_TOKEN` | `false` | Development only: return reset token in API |
| `RATE_LIMIT_API_*` | 600 / 15 min | Global API limit |
| `RATE_LIMIT_LOGIN_*` | 10 / 15 min | Login limit per IP + email |
| `RATE_LIMIT_REGISTER_*` | 20 / hour | Registration limit per IP |
| `RATE_LIMIT_PASSWORD_RESET_*` | 5 / 15 min | Reset request limit |

### Frontend (see `frontend/.env.example`)

| Variable | Default | Purpose |
|---|---|---|
| `VITE_API_URL` | `http://localhost:5000/api` | API base URL |
| `VITE_CSRF_COOKIE_NAME` | `ems_csrf` | Must match backend `CSRF_COOKIE_NAME` |

---

## 6. Workflows

### Registration
1. User opens `/register`.
2. The page reads `/auth/config` to check whether registration is enabled and to show the password policy.
3. `POST /auth/register` creates a `USER` with status `ACTIVE`. Any `role` or `status` sent by the client is ignored.
4. The user is signed in immediately.

### Administrator creates an account
1. ADMIN opens **User access** (`/admin/users`) and clicks **Add user**.
2. Sets name, email, initial password, role and status.
3. The account can sign in immediately unless it is `INACTIVE` or `LOCKED`.
4. The password can later be reset by an administrator from the same page.

### Changing a role or status
- Role and status are changed with the selectors in the user table.
- Self-changes are blocked by the API and disabled in the UI.
- Deactivating, locking or demoting the last active administrator returns `LAST_ACTIVE_ADMIN`.
- The affected user's next request is rejected immediately (the API re-reads the account from MySQL).

### Employee visibility
- ADMIN can open **Settings** and switch between `own` and `all`.
- `own`: a USER sees only the employee record whose `user_id` matches their account.
- `all`: a USER sees the full directory read-only.
- In both modes, all write endpoints remain ADMIN-only.

### Password reset
1. User opens `/forgot-password` and submits their email.
2. The API always returns the same generic message, so it cannot be used to enumerate accounts.
3. In development with `DEV_EXPOSE_RESET_TOKEN=true`, the UI shows a development reset link. In production this token must be delivered by email (see Limitations).
4. `POST /auth/reset-password` validates the single-use token, updates the hash, bumps `token_version`, and clears the reset token.

### Audit review
- ADMIN opens **Audit logs** (`/admin/audit-logs`).
- Filters: action, actor user ID, date range.
- Metadata is shown on demand; sensitive values are redacted at write time.

---

## 7. API overview

All endpoints are prefixed with `/api`. Successful responses use:

```json
{ "success": true, "message": "optional", "data": { } }
```

Errors use:

```json
{ "success": false, "message": "...", "code": "SOME_CODE", "errors": [], "requestId": "..." }
```

### Permission matrix

| Method | Endpoint | Access |
|---|---|---|
| GET | `/health` | Public |
| GET | `/auth/csrf` | Public (issues CSRF cookie) |
| GET | `/auth/config` | Public |
| POST | `/auth/register` | Public if registration enabled |
| POST | `/auth/login` | Public |
| POST | `/auth/logout` | Public (clears cookie) |
| GET | `/auth/password-policy` | Public |
| POST | `/auth/forgot-password` | Public |
| POST | `/auth/reset-password` | Public (valid token) |
| GET | `/auth/me` | Authenticated |
| GET / PATCH | `/profile` | Authenticated (own account) |
| POST | `/profile/password` | Authenticated (own account) |
| GET | `/departments` | Authenticated |
| GET | `/employees` | Authenticated, scoped |
| GET | `/employees/:id` | Authenticated, scoped |
| POST | `/employees` | ADMIN |
| PUT | `/employees/:id` | ADMIN |
| DELETE | `/employees/:id` | ADMIN |
| GET | `/dashboard/stats` | Authenticated (role-aware payload) |
| GET | `/users` | ADMIN |
| GET | `/users/:id` | ADMIN |
| POST | `/users` | ADMIN |
| PATCH | `/users/:id` | ADMIN |
| PATCH | `/users/:id/role` | ADMIN |
| PATCH | `/users/:id/status` | ADMIN |
| POST | `/users/:id/password-reset` | ADMIN |
| GET | `/audit-logs` | ADMIN |
| GET | `/audit-logs/actions` | ADMIN |
| GET | `/settings` | ADMIN |
| PUT | `/settings` | ADMIN |

### Common query parameters
- `page` (1+), `limit` (1–100)
- `search` (max 100 chars, LIKE wildcards escaped)
- `sort`, `order` (allowlisted columns only)
- Employees also support `department` and `status`.
- Users also support `role` and `status`.
- Audit logs also support `action`, `actorId`, `from`, `to`.

### CSRF usage
State-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) require:
1. the `ems_csrf` cookie (issued by `GET /auth/csrf`);
2. a matching `X-CSRF-Token` header;
3. an `Origin` header in the allowlist (when an Origin is present).

The SPA fetches the token on startup, retries once after a CSRF failure, and re-issues it after login/logout.

---

## 8. Testing and verification

### Backend integration tests

```powershell
cd D:\employee-management-system\backend
npm test
```

The suite uses Node's built-in test runner against a real MySQL server. It creates and drops `employee_management_test` (and `employee_management_migration_test` for migration tests). It sets `NODE_ENV=test`, low bcrypt rounds and high rate limits, except in the dedicated rate-limit test.

Coverage includes:
- registration, duplicate emails, weak passwords, role/status injection
- login success/failure, unknown/inactive/locked accounts, lockout and expiry
- token expiry, tampering and `token_version` invalidation
- password change and single-use reset flow
- CSRF missing/mismatched/origin checks
- security headers, CORS allowlist
- SQL injection attempts in login/search/filter/sort
- validation errors and mass-assignment protection
- oversized bodies, safe error bodies, secret redaction
- last-admin protection, self-role/status prevention
- employee visibility (`own` / `all`) and read-only enforcement
- admin user management and audit logging
- migration preservation and idempotency

Run a single file:

```powershell
node --test --test-concurrency=1 "tests/authorization.test.js"
```

### Frontend lint and build

```powershell
cd D:\employee-management-system\frontend
npm run lint
npm run build
```

The production build is written to `frontend/dist`.

### Verified results (14 December 2026)

| Check | Command | Result |
|---|---|---|
| Backend integration suite | `npm test` (backend) | **49 passed, 0 failed**, ~20 s |
| Frontend lint | `npm run lint` (frontend) | **0 errors, 0 warnings** |
| Frontend production build | `npm run build` (frontend) | **success** (`dist/` generated) |
| Dependency audit | `npm audit --omit=dev` (both) | **0 vulnerabilities** |
| Dev database preserved | manual MySQL query | **1 user, 1 employee, 5 departments** unchanged; all linked correctly |
| Migration rerun | `npm run migrate` | reports up to date; no data loss |
| Bootstrap CLI | temporary database | created ADMIN, idempotent on second run, password never printed |
| Live API smoke test | `/api/health`, `/api/auth/csrf`, anonymous `/api/auth/me` | **200 / 200 / 401** with security headers |

### Manual smoke test

```powershell
# API health
Invoke-RestMethod http://localhost:5000/api/health | ConvertTo-Json

# Sign in (use your own account)
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$csrf = Invoke-RestMethod http://localhost:5000/api/auth/csrf -WebSession $session
$body = @{ email = "admin@example.com"; password = "Your!Str0ngPass#2026" } | ConvertTo-Json
Invoke-RestMethod http://localhost:5000/api/auth/login -Method Post -Body $body -ContentType "application/json" `
  -Headers @{ "X-CSRF-Token" = $csrf.data.csrfToken } -WebSession $session | ConvertTo-Json
```

---

## 9. Security notes and remaining risks

Implemented:
- Bcrypt hashing; no plaintext passwords in the database, logs or API responses.
- HttpOnly JWT cookie, short default lifetime, session invalidation via `token_version`.
- Role/status read from MySQL on every request; frontend hiding is not the security boundary.
- CSRF double-submit + Origin allowlist, Helmet, CORS allowlist, rate limiting, body limits.
- Parameterized SQL, sort allowlists, pagination clamps, LIKE escaping.
- Centralized error handling with request IDs; stack traces are server-log only.
- Audit logging with secret redaction.
- Last-admin protection and self-privilege-change prevention.

Known limitations / follow-ups:
- **Password reset delivery**: the API creates a secure token but does not send email. Set `DEV_EXPOSE_RESET_TOKEN=false` in production and integrate an email provider; the current UI exposes the link only when that flag is enabled.
- **In-memory rate limiting**: limits are per process. For multiple API instances, move the limiter to Redis or another shared store.
- **No MFA/email verification**: add these for higher-assurance deployments.
- **Migrations are CLI-driven**: run `npm run migrate` during deployment; there is no automatic migration on server start.
- **Existing administrator**: after migrating an existing installation, promote a trusted account with `npm run bootstrap:admin` before relying on admin features.
- **Audit retention**: no automatic pruning/archiving is configured.
- **HTTPS/proxy**: terminate TLS at a trusted proxy, set `TRUST_PROXY=1`, `COOKIE_SECURE=true`, and use `COOKIE_SAME_SITE=none` only for genuinely cross-site deployments.
- **Backups**: configure MySQL backups and test restores before production use.

---

## 10. Troubleshooting

| Symptom | Fix |
|---|---|
| `Invalid environment configuration` | Set a 32+ character `JWT_SECRET`; example values are rejected. |
| `ECONNREFUSED` | Start MySQL and verify `DB_HOST` / `DB_PORT`. |
| `Access denied for user` | Check `DB_USER` / `DB_PASSWORD`. |
| `Unknown database` | Run `npm run migrate`. |
| `The users table has no role column` | Run `npm run migrate` before bootstrapping. |
| CORS or cookie failures | Keep `CLIENT_ORIGIN` exactly equal to the frontend origin (scheme + host + port). |
| `CSRF_INVALID` | Reload the SPA so it can fetch a fresh `ems_csrf` cookie/token. |
| Login says account locked | Wait for `LOGIN_LOCK_MINUTES`, or have an administrator reactivate/unlock the account. |
| `EADDRINUSE` | Change `PORT` or stop the process using it: `Get-NetTCPConnection -LocalPort 5000`. |
| Tests cannot create a database | Ensure the MySQL user may create/drop `employee_management_test` and `employee_management_migration_test`. |

## Live Link

https://employee-management-system-lemon-ten.vercel.app/login
