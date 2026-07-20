# FHIR Patient App — Setup and Usage Instructions

This guide covers local installation, configuration, development, testing,
production builds, Docker considerations, troubleshooting, and the normal Git
workflow for the FHIR Patient App.

## 1. What the application does

The application is a Bun and React patient viewer. Its Bun server:

- serves the React frontend;
- authenticates users through `POST /login`;
- proxies requests from `/fhir/*` to a configured FHIR server; and
- adds the configured bearer token to upstream FHIR requests so that the token
  is not exposed to browser code.

The application listens on port `8080` by default.

## 2. Prerequisites

Install or obtain the following before starting:

- Git;
- Bun (the project was initialized with Bun `1.3.14`); and
- access to a FHIR server, including its base URL and a valid bearer token.

Confirm the local tools are available:

```bash
git --version
bun --version
```

If Bun is not installed, follow the installation instructions at
<https://bun.com/docs/installation>.

## 3. Clone the repository

```bash
git clone https://github.com/ShyamNalwade/Data_Engineering_Projects.git
cd Data_Engineering_Projects/FHIR-Patient-App
```

## 4. Configure environment variables

Create a file named `env` in the `FHIR-Patient-App` directory:

```dotenv
FHIR_BASE_URL=https://your-fhir-server.example.com/fhir
BEARER_TOKEN=replace-with-a-valid-token
LOGIN_USERNAME=admin
LOGIN_PASSWORD=replace-with-a-strong-password
PORT=8080
```

Environment variables:

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `FHIR_BASE_URL` | Yes | None | Base URL of the upstream FHIR API. |
| `BEARER_TOKEN` | Yes | None | Bearer token sent to the upstream FHIR API. |
| `LOGIN_USERNAME` | Recommended | `admin` | Username accepted by the app login endpoint. |
| `LOGIN_PASSWORD` | Recommended | `abc123` | Password accepted by the app login endpoint. |
| `PORT` | No | `8080` | Local HTTP port used by the Bun server. |

The `env` file is ignored by Git. Never commit bearer tokens, passwords, or
other secrets. Use unique credentials in every shared or deployed environment;
the built-in login defaults are for local development only.

## 5. Install dependencies

From the `FHIR-Patient-App` directory, run:

```bash
bun install
```

The lockfile is committed, so Bun will use the dependency versions recorded in
`bun.lock`.

## 6. Start the development server

```bash
bun dev
```

Open <http://localhost:8080> in a browser. If `PORT` was changed in `env`, use
that port instead.

The development command enables hot reloading. Sign in with the values from
`LOGIN_USERNAME` and `LOGIN_PASSWORD`.

Stop the server with `Ctrl+C`.

## 7. Run the automated tests

Run the complete test suite:

```bash
bun test
```

Run one test file when working on a specific area:

```bash
bun test src/patientName.test.ts
bun test src/PatientDetails.test.ts
bun test src/HedisMeasures.test.ts
```

The tests cover patient-name selection, patient-detail sorting and vital-sign
chart preparation, and HEDIS measure evaluation.

## 8. Create a production frontend build

```bash
bun run build
```

The command recreates `dist/` and writes the minified browser assets there.
The `dist/` directory is generated and ignored by Git.

## 9. Run in production mode

Make sure the `env` file contains production-safe values, then run:

```bash
bun start
```

The `start` script sets `NODE_ENV=production`, loads `env`, and starts the Bun
server. For an internet-facing deployment, put the app behind HTTPS, manage
secrets through the deployment platform, and restrict network access to the
FHIR service.

## 10. FHIR proxy behavior

Browser requests to paths such as:

```text
/fhir/Patient
/fhir/Patient/123
/fhir/Observation?patient=123
```

are forwarded to `FHIR_BASE_URL`. The server replaces the request's
authorization header with:

```text
Authorization: Bearer <BEARER_TOKEN>
```

The proxy supports `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`, and
`HEAD`. A missing FHIR URL or token produces a server error explaining which
setting is absent.

## 11. Docker status and required corrections

The current `Dockerfile` is not ready for a reliable build as checked in:

- the example `docker build` and `docker run` shell commands are appended to
  the Dockerfile and must be removed from the file before building; and
- the container must receive an `env` file because the package `start` command
  explicitly uses `--env-file=env`.

After correcting the Dockerfile and arranging secure runtime configuration,
the intended commands are:

```bash
docker build -t fhir-patient-app .
docker run --rm -p 8080:8080 --env-file env fhir-patient-app
```

Do not copy a real `env` file into an image or commit it to Git. Before using
Docker for production, verify the image locally with the same test FHIR service
used for local development.

## 12. Troubleshooting

### `FHIR_BASE_URL not configured`

Confirm that the file is named exactly `env`, is in the project root, and
contains `FHIR_BASE_URL=...`. Restart the server after changing it.

### `BEARER_TOKEN not configured`

Add a current token to `env` and restart the server. Do not paste the token into
source files or commit it.

### FHIR requests return `401` or `403`

The bearer token may be expired or may not have permission to access the
requested FHIR resources. Obtain a current token with the required scopes.

### The application login is rejected

Use the `LOGIN_USERNAME` and `LOGIN_PASSWORD` values from `env`. If those
variables are absent, the local defaults are `admin` and `abc123`.

### Port `8080` is already in use

Set another port in `env`, for example `PORT=8081`, restart the server, and open
the new URL.

### Dependencies or the lockfile are out of sync

Run:

```bash
bun install
bun test
```

Commit `bun.lock` whenever an intentional dependency change updates it.

## 13. Git workflow

Before committing a change:

```bash
bun test
bun run build
git status
```

Then create and push a focused commit:

```bash
git add <changed-files>
git commit -m "Describe the change"
git push origin main
```

Check `git status` before every commit. Files containing credentials and local
generated content—especially `env`, `.env`, `node_modules/`, and `dist/`—must
remain untracked.

