# MediFlow DZ — Production Central Backend Deployment Guide

This package contains everything required to deploy the authoritative centralized backend for MediFlow DZ multi-device clinic synchronization.

---

## Architecture Overview

```
                                      ┌─────────────────────────────────────────────────────────┐
                                      │ Authoritative Licence Worker                            │
                                      │ (Cloudflare Worker / Authoritative KMS)                 │
                                      └────────────────────────┬────────────────────────────────┘
                                                               │ Remote verify
                                                               ▼
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ PRODUCTION CENTRAL BACKEND (Express + Persistent SQLite WAL)                                  │
│ Production Endpoint: https://api.mediflow.dz/api/central                                      │
│ Database File: /data/mediflow-central.db                                                      │
└──────────────┬──────────────────────────────┬───────────────────────────────┬─────────────────┘
               │                              │                               │
               │ HTTPS (Bearer Auth)          │ HTTPS (Bearer Auth)           │ HTTPS (Bearer Auth)
               ▼                              ▼                               ▼
     ┌───────────────────┐          ┌───────────────────┐           ┌───────────────────┐
     │ Clinic Computer A │          │ Clinic Computer B │           │ Clinic Computer C │
     │ (Admin / Doctor)  │          │ (Doctor Desk)     │           │ (Secretary Desk)  │
     │ Local SQLite Copy │          │ Local SQLite Copy │           │ Local SQLite Copy │
     └───────────────────┘          └───────────────────┘           └───────────────────┘
```

---

## Deployment Option 1: Docker Compose (Recommended for Ubuntu VPS)

### 1. Requirements
- Ubuntu 22.04+ or Debian 12 VPS with public IP and domain DNS pointing to server (e.g. `api.mediflow.dz`).
- Docker engine and Docker Compose installed:
  ```bash
  curl -fsSL https://get.docker.com -o get-docker.sh && sudo sh get-docker.sh
  ```

### 2. Deploy Service
1. Copy the `central-backend-deployment/` folder to your server:
   ```bash
   scp -r central-backend-deployment user@api.mediflow.dz:/opt/mediflow-central
   ```
2. SSH into your server:
   ```bash
   cd /opt/mediflow-central
   cp .env.production.example .env
   ```
3. Build and run in detached mode:
   ```bash
   docker compose up -d --build
   ```
4. Verify container health:
   ```bash
   docker compose ps
   curl http://localhost:4000/api/central/health
   ```
   Expected response:
   ```json
   {"status":"ok","time":"2026-..."}
   ```

---

## Deployment Option 2: Systemd + Nginx + Let's Encrypt SSL

### 1. System Setup
```bash
sudo apt update && sudo apt install -y nodejs npm nginx certbot python3-certbot-nginx
sudo mkdir -p /var/www/mediflow-backend /var/mediflow-data
sudo chown -R $USER:$USER /var/www/mediflow-backend /var/mediflow-data
```

### 2. Copy Code & Install Dependencies
```bash
cp server.cjs centralBackend.cjs package.json /var/www/mediflow-backend/
cd /var/www/mediflow-backend
npm install --omit=dev
```

### 3. Configure Systemd Service
Create `/etc/systemd/system/mediflow-central.service`:
```ini
[Unit]
Description=MediFlow DZ Production Central Backend
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/var/www/mediflow-backend
ExecStart=/usr/bin/node server.cjs
Restart=always
RestartSec=5
Environment=NODE_ENV=production
Environment=PORT=4000
Environment=MEDIFLOW_CENTRAL_DB_PATH=/var/mediflow-data/mediflow-central.db
Environment=WORKER_LICENSE_API=https://mediflow-license-service.ahmed-alouani-dz.workers.dev/api/license

[Install]
WantedBy=multi-user.target
```

Enable and start:
```bash
sudo systemctl daemon-reload
sudo systemctl enable mediflow-central
sudo systemctl start mediflow-central
sudo systemctl status mediflow-central
```

### 4. Configure Nginx Reverse Proxy with SSL
Create `/etc/nginx/sites-available/api.mediflow.dz`:
```nginx
server {
    server_name api.mediflow.dz;

    client_max_body_size 50M;

    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

Enable site and issue SSL certificate:
```bash
sudo ln -s /etc/nginx/sites-available/api.mediflow.dz /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl restart nginx
sudo certbot --nginx -d api.mediflow.dz
```

---

## Client Configuration

In packaged desktop builds (`isPackagedBuild: true`), the application connects directly to the central backend endpoint:
- **Default production endpoint**: `https://api.mediflow.dz/api/central`
- **Clinic-specific override**: If a private clinic deploys an on-premise central backend or custom domain, configure either:
  1. Environment variable: `MEDIFLOW_CENTRAL_BACKEND_URL=https://cabinet-dr-benali.dz/api/central`
  2. Local config file: `%APPDATA%/MediFlow DZ/central-backend-config.json` (or `~/.config/MediFlow DZ/...` on Linux):
     ```json
     {
       "backendUrl": "https://cabinet-dr-benali.dz/api/central"
     }
     ```

---

## Database Backup and Disaster Recovery

SQLite in WAL mode supports online zero-downtime backups via the SQLite backup API:
```bash
# Automated daily backup script (/etc/cron.daily/mediflow-backup.sh)
#!/bin/bash
BACKUP_DIR="/var/backups/mediflow-central"
mkdir -p "$BACKUP_DIR"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
sqlite3 /var/mediflow-data/mediflow-central.db ".backup '$BACKUP_DIR/mediflow_backup_$TIMESTAMP.db'"
# Retain last 30 daily backups
find "$BACKUP_DIR" -type f -name "*.db" -mtime +30 -delete
```
