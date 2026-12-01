# Solution Gallery

A platform for keeping all your solutions and their assets (demo videos, decks, documents, diagrams) in one place, and for showing them to customers.

* **Admin console:** onboard users, define roles and audiences, organise **projects → solutions → assets**, write descriptions (upload Markdown or **generate with Mistral AI**), and set what each role or user can see.
* **User gallery:** users see only the solutions assigned to them. The solution page works like YouTube: the main demo video plays at the top, the formatted description sits below it, and the right sidebar holds the other demo videos and asset tiles with thumbnails. A **Try out solution** button opens the live demo in a new window.
* **Azure-native:** files live in Azure Blob Storage in a clear folder tree, the database is PostgreSQL, and the app runs as one container on **Azure Container Apps** or a single **Azure VM**.
* **Direct browser-to-Blob uploads:** every asset (videos, decks, documents, images) streams straight from the admin's browser to Blob Storage in parallel chunks, so even multi-GB videos never pass through the app server.
* **Storage connection managed in the UI:** admins connect, test and switch the Blob Storage account in **Admin → Settings → Storage**. No redeploy is needed.

---

## Architecture

```
┌──────────────────────────── Docker image (single container) ───────────────────────────┐
│  React 19 + Vite + Tailwind v4 SPA   ──►   FastAPI (Python 3.13)                        │
│  (served as static files)                  ├─ JWT auth in an httpOnly cookie, bcrypt    │
│                                            ├─ RBAC: admin / user + audience roles       │
│                                            ├─ Per-audience view config (grants)         │
│                                            ├─ Mistral AI (streaming)                    │
│                                            └─ Alembic migrations on start-up            │
└───────────────┬──────────────────────────────────────┬──────────────────────────────────┘
                │ SQLAlchemy                           │ azure-storage-blob
     Azure Database for PostgreSQL             Azure Blob Storage (private container)
                                               ▲ browser streams via short-lived read SAS URLs
                                               ▲ browser uploads via short-lived write SAS URLs
```

### Direct upload flow

```
Browser                         API                                  Azure Blob Storage
  │ 1. POST …/upload-session  ─►  validate type & size, build path,
  │ ◄── write-only SAS URL + signed ticket (no DB row yet)
  │ 2. PUT ?comp=block  ×N (8 MiB blocks, 4 in parallel, retries) ─────────────► blocks
  │    PUT ?comp=blocklist ─────────────────────────────────────────────────────► commit
  │ 3. POST …/complete (ticket + browser thumbnail) ─► verify blob exists & size,
  │                                                   register asset, office thumbnail
  │                                                   extraction in the background
  │ ◄── asset
```

* The ticket is an HMAC-signed token, valid for 12 hours, that binds the solution, asset ID, blob path, declared size and type. Completing an upload twice, tampering with the ticket, or uploading more bytes than declared is rejected.
* A failed or cancelled upload is cleaned up (`POST /api/admin/uploads/abort`). Uncommitted blocks expire on their own after 7 days.
* When the **local disk** backend is active (development), the same flow uses a single authenticated `PUT /api/uploads/local`.
* The storage account needs **CORS** for the site's origin (methods GET, HEAD, PUT, OPTIONS). The Settings page applies it automatically when you save.

### Storage settings (Admin → Settings → Storage)

* Choose **Azure Blob Storage** (connection string or managed identity) or **Local disk** (development only), and set the container, signed-link lifetime, upload size limit, CORS origins and an optional public-endpoint override for emulators.
* **Test connection** runs these checks: authenticate, find or create the container, write/read/delete a probe blob, check that read and write SAS URLs work, and apply CORS. **Save & apply** refuses to save a configuration that fails these checks.
* The connection string is stored **encrypted** (Fernet, with a key derived from `SECRET_KEY`) and is never sent back to the browser.
* Every replica or worker picks up the new configuration within about 10 seconds. **Use environment defaults** removes the UI override.
* Switching to a different account doesn't move existing files. Copy the container with `azcopy` first.

### Blob storage layout

```
solution-gallery/                         (container)
└── projects/<project-slug>/
    └── solutions/<solution-slug>/
        ├── content/description.md        ← always synced with the editor
        ├── cover/<id>.jpg
        ├── videos/<asset-id>/<file>.mp4
        ├── presentations/<asset-id>/<file>.pptx
        ├── documents/<asset-id>/<file>.pdf
        ├── images/<asset-id>/<file>.png
        ├── other/<asset-id>/<file>
        └── thumbnails/<asset-id>.jpg
```

### Thumbnails

| Asset | How the thumbnail is made |
|---|---|
| Video (upload) | A frame is captured in the browser at upload time, and the duration is recorded |
| PDF | Page 1 is rendered in the browser with pdf.js |
| PPTX / DOCX / XLSX | The preview image embedded in the Office file is extracted on the server, in the background after a direct upload |
| Image | Rendered in the browser. The server falls back to building it from the stored file if that fails |
| YouTube link | YouTube's own thumbnail |
| Anything else | A styled tile for the asset type. Admins can upload a custom thumbnail for any asset |

### Access model

* **Admins** see and manage everything.
* **Roles** are audiences such as *Partners*, *BFSI customers* or *Contoso*. A user can belong to several roles.
* A **grant** gives a role or a single user access to one solution. Each grant sets the view for that audience:
  * show or hide the description
  * show or hide the *Try out* button
  * allow downloads, or make it view-only
  * show **all assets** (including future uploads) or a **hand-picked** set
* When a user has several grants, the views are merged and the most permissive setting wins. Only **published** solutions appear in the gallery.
* **Preview as** in the editor shows exactly what a given role or user will see.

---

## Running locally

### Option A: Docker (production-like: PostgreSQL + Azurite)

```bash
cp .env.example .env          # optional: set MISTRAL_API_KEY, ADMIN_EMAIL, ADMIN_PASSWORD
docker compose up --build
```

Open http://localhost:8000 and sign in with `admin@example.com` / `ChangeMe!123` (or the values from your `.env`).

### Option B: Run directly (SQLite + local file storage)

```bash
# backend
cd backend
python -m venv .venv && . .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
alembic upgrade head
uvicorn app.main:app --reload --reload-dir app --port 8000

# frontend (second terminal)
cd frontend
npm install
npm run dev                                         # http://localhost:5173 (proxies /api)
```

Run the tests with `cd backend && pytest -q`.

---

## Deploying to Azure

### Option 1: Azure Container Apps (managed, autoscaling)

You need the Azure CLI (`az login`). You don't need Docker locally, because the image is built inside Azure Container Registry.

```powershell
# PowerShell
./deploy/azure/container-apps/deploy.ps1 -ResourceGroup rg-solution-gallery -Location westeurope `
    -AdminEmail admin@yourcompany.com -MistralApiKey "<your-mistral-key>"
```

```bash
# bash
MISTRAL_API_KEY=<key> ./deploy/azure/container-apps/deploy.sh rg-solution-gallery admin@yourcompany.com westeurope
```

The script deploys [`deploy/azure/container-apps/main.bicep`](deploy/azure/container-apps/main.bicep), which creates:

| Resource | Purpose |
|---|---|
| Azure Container Registry | Stores the app image. The app pulls it with a managed identity, so no admin credentials are needed |
| Azure Container Apps | Runs the app over HTTPS, scales on HTTP load from 1 to 5 replicas, with health and readiness probes |
| PostgreSQL Flexible Server 16 | Application database (TLS required) |
| Storage Account + `solution-gallery` container | Private blob store with soft delete, accessed through read-only SAS URLs |
| Log Analytics | Container logs |

All secrets (signing key, database URL, storage connection string, Mistral key) are stored as **Container App secrets**. The admin email and password you pass (`-AdminEmail`, `-AdminPassword` / `SG_ADMIN_PASSWORD`) are stored as settings and re-applied on every start. Pass the same password on every redeploy; passing a different one changes it.

**Redeploying after code changes:** run the script again with the same `SG_SECRET_KEY` and `SG_PG_PASSWORD` environment variables (the script prints them).

### Option 2: a single Azure VM (Docker + Caddy HTTPS)

The VM runs three containers with Docker Compose: **Caddy** (automatic Let's Encrypt HTTPS), the **app**, and **PostgreSQL 16**. Everything is driven by two scripts in [`deploy/azure/`](deploy/azure/).

**Prerequisites:** an Ubuntu 22.04/24.04 (or Debian 12) VM; inbound ports **22, 80 and 443** open in its network security group; and, for HTTPS, a DNS name pointing at the VM. The free Azure DNS label works: Public IP → Configuration → DNS name label.

#### Manual setup on the VM

```bash
# 1. Connect to the VM
ssh azureuser@<vm-dns-name-or-ip>

# 2-3. Put the project on the VM, either with git ...
git clone <your-repo-url> solution-gallery && cd solution-gallery
#      ... or from Windows:  tar -czf release.tgz --exclude=node_modules --exclude=.venv --exclude=.git -C . .
#                            scp release.tgz azureuser@<vm>:~   then on the VM:
#                            mkdir solution-gallery && tar -xzf release.tgz -C solution-gallery && cd solution-gallery

# 4. Install Docker + compose plugin + swap + auto security updates (repo script)
bash deploy/azure/vm-setup.sh
newgrp docker            # or log out and back in, so `docker` works without sudo

# 5. Verify
docker --version && docker compose version

# 6. First run: creates deploy/.env with random secrets, then stops so you can fill in your settings
bash deploy/azure/deploy.sh
nano deploy/.env         # set ADMIN_EMAIL, SITE_DOMAIN and (optionally) MISTRAL_API_KEY

# 7. Build and start everything
bash deploy/azure/deploy.sh
```

`deploy/.env` (mode 600, never copied into the image):

| Setting | |
|---|---|
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | **Required.** The administrator's login, and the **only** place it is set: edit the values and run `deploy.sh` again to change it. Password: at least 8 characters with letters and numbers, no `'`. The email is also used for Let's Encrypt notices |
| `SITE_DOMAIN` | Host name pointing at the VM, e.g. `solgallery-ab12.westeurope.cloudapp.azure.com`. If you leave it empty, the site is served over plain **HTTP** on the VM's IP (for testing only) |
| `MISTRAL_API_KEY` | Optional. Turns on *Generate with AI* |
| `AZURE_STORAGE_CONNECTION_STRING` | Optional. You can instead start on local disk and connect Blob Storage in **Admin → Settings → Storage** |
| `SECRET_KEY`, `POSTGRES_PASSWORD` | Generated on the first run. Don't change them afterwards |

`deploy.sh` validates the settings. It then builds the image, starts the stack, waits until the app reports healthy, and schedules a **nightly database backup** (`~/solution-gallery-backups`, kept for 14 days). At the end it prints the URL. **To deploy a new version**, update the code (`git pull`, or copy a new release) and run `bash deploy/azure/deploy.sh` again. Data, secrets and certificates are kept.

Day-to-day commands, run from the project folder on the VM:

```bash
docker compose -f deploy/azure/docker-compose.yml ps            # status
docker compose -f deploy/azure/docker-compose.yml logs -f app   # app logs (caddy: certificate issues)
docker compose -f deploy/azure/docker-compose.yml restart app
bash deploy/azure/backup.sh                                     # backup now
```

#### Fully automated from your PC

[`deploy/azure-vm/deploy-vm.ps1`](deploy/azure-vm/deploy-vm.ps1) (or `deploy-vm.sh`) does all of the above for you. It creates the resource group, a private Storage Account and the VM with a DNS name, and opens the ports. It then copies the project to `~/solution-gallery` and runs the same `vm-setup.sh` and `deploy.sh` scripts non-interactively. You need the Azure CLI (`az login`) plus `ssh`, `scp` and `tar`, which are built into Windows 10/11.

```powershell
./deploy/azure-vm/deploy-vm.ps1 -ResourceGroup rg-solution-gallery-vm -AdminEmail admin@yourcompany.com `
    -SshAllowedCidr <your-public-ip>/32 -MistralApiKey "<your-mistral-key>"
```

```bash
MISTRAL_API_KEY=<key> ./deploy/azure-vm/deploy-vm.sh -g rg-solution-gallery-vm -e admin@yourcompany.com -c <your-ip>/32
```

| Option (PowerShell / bash) | What it does |
|---|---|
| `-Domain` / `-d` | Use your own domain (point a CNAME at the VM's DNS name first) |
| `-SkipStorage` / `-k` | Don't create a storage account; connect one later in the admin console |
| `-VmSize` / `-s` | Choose a different VM size |
| `-Location` / `-l` | Choose a different region |

Run the same command again to deploy a new version.

> **Other hosts:** the image is a standard Linux container that listens on `$PORT` (default 8000). It also runs on Azure App Service for Containers or AKS. Configure it with the environment variables in `.env.example`.

---

## Configuration reference

| Variable | Default | Notes |
|---|---|---|
| `ENVIRONMENT` | `development` | `production` turns off the API docs and requires a `SECRET_KEY` |
| `SECRET_KEY` | — | Signs JWTs and local file URLs. **Required in production** |
| `COOKIE_SECURE` | `false` | Set to `true` behind HTTPS |
| `DATABASE_URL` | SQLite | `postgresql://user:pass@host:5432/db?sslmode=require` |
| `STORAGE_BACKEND` | `local` | `azure` in production. The **storage values in this table are defaults**; Admin → Settings → Storage overrides them at runtime |
| `AZURE_STORAGE_CONNECTION_STRING` | — | Or use `AZURE_STORAGE_ACCOUNT_URL` with a managed identity (user-delegation SAS) |
| `AZURE_STORAGE_CONTAINER` | `solution-gallery` | Created automatically |
| `AZURE_STORAGE_CORS_ORIGINS` | — | Browser origins that may upload directly. Applied to the account on start |
| `SAS_EXPIRY_MINUTES` | `120` | How long asset URLs stay valid |
| `UPLOAD_SAS_EXPIRY_MINUTES` | `720` | How long upload tickets and write SAS URLs stay valid |
| `MAX_UPLOAD_MB` | `2048` | Maximum size per upload |
| `MISTRAL_API_KEY` | — | Turns on *Generate with AI*, *Improve with AI* and tag suggestions |
| `MISTRAL_MODEL` | `mistral-large-latest` | Any Mistral chat model |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | — | The configuration-managed administrator. Applied on **every start**: the account is created, or its email and password are updated to match. In production the default or a weak password stops the app from starting. The UI can't change these credentials |

## Security notes

* Passwords are hashed with bcrypt. Sessions use an httpOnly, SameSite=Lax JWT cookie. Failed sign-ins are rate-limited.
* The main administrator's credentials live only in configuration (`ADMIN_EMAIL` / `ADMIN_PASSWORD`). That account can't be deleted, demoted, deactivated or have its password changed or reset from the UI.
* Users onboarded by an admin get a temporary password and must change it at first sign-in.
* Storage credentials entered in the UI are encrypted at rest and never returned to the browser. Upload tickets are signed and scoped to one blob.
* Blobs are never public. Each viewer gets a short-lived **read-only** SAS URL. Download links are only issued when that audience is allowed to download.
* Executable and HTML uploads are rejected. In local-storage mode, risky file types are served with a sandboxing CSP.
* Security headers (nosniff, frame options, referrer policy, HSTS when secure) are set on every response.

## Project structure

```
backend/   FastAPI app (app/), Alembic migrations, tests
frontend/  React + TypeScript + Tailwind SPA
docker/    container entrypoint (runs migrations, then uvicorn)
deploy/    azure/                 VM: vm-setup.sh, deploy.sh, docker-compose.yml, Caddyfile, backup.sh
           azure/container-apps/  Azure Container Apps: Bicep + deploy scripts
           azure-vm/              provision a VM from your PC and run the scripts above remotely
```
