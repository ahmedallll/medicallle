# MediFlow DZ — Déploiement du Serveur Central Multi-Postes

Ce dossier contient le serveur central autonome (`centralBackend.cjs` + `server.cjs`) permettant à plusieurs ordinateurs d'une même clinique d'utiliser **une seule licence clinique**, une authentification centralisée des employés et une synchronisation fiable de la base médicale.

> **Mode Local vs Mode Distant :**
> - Tant que `central-backend-config.json` contient l'URL placeholder `https://YOUR-REAL-BACKEND-DOMAIN/api/central`, l'application desktop fonctionne en **Mode Local** autonome (stockage local uniquement).
> - Dès que `backendUrl` pointe vers votre serveur central HTTPS déployé (ex. `https://central.votre-clinique.dz/api/central`), l'application passe strictement en **Mode Clinique Multi-Postes Distant** (sans basculement silencieux vers le mode local en cas de panne réseau).

---

## 1. Déploiement Rapide avec Docker Compose (Recommandé)

```bash
cd central-backend-deployment
cp .env.production.example .env
# Ajustez PORT / CORS_ALLOW_ORIGIN / MEDIFLOW_LICENSE_API_URL si besoin dans .env
docker compose up -d --build
```

Vérifiez l'état et les endpoints de santé :

```bash
docker compose ps
curl -fsS http://127.0.0.1:8080/health
curl -fsS http://127.0.0.1:8080/api/central/health
```

La base SQLite autoritative est persistée dans le volume Docker `mediflow_central_data` au chemin `/data/mediflow-central-authoritative.db` (mode WAL).

---

## 2. Déploiement Direct avec Node.js (Sans Docker)

Prérequis : Node.js 20 ou 22 LTS et outils de compilation C++ pour `better-sqlite3` (`build-essential python3`).

```bash
cd central-backend-deployment
npm install --omit=dev
cp .env.production.example .env
export MEDIFLOW_CENTRAL_DB_PATH=/var/lib/mediflow/mediflow-central-authoritative.db
export PORT=8080
export MEDIFLOW_LICENSE_API_URL=https://techdesk-license-api.ahmedmeraimi685.workers.dev
node server.cjs
```

Il est conseillé de superviser `node server.cjs` via `systemd` ou `pm2`.

---

## 3. Reverse Proxy HTTPS (Nginx ou Caddy)

Exposez toujours le serveur central en **HTTPS** devant les postes clients Windows :

- **Caddy** (certificat TLS Let's Encrypt automatique) : voir `Caddyfile.example`
- **Nginx** (avec Certbot) : voir `nginx.conf.example`

Assurez-vous que la limite de taille de requête (`50MB`) soit conservée pour la synchronisation initiale des dossiers/ordonnances.

---

## 4. Configuration des Postes Clients (Electron)

Avant de compiler l'installeur Windows (`npm run electron:release`), ou dans le dossier `resources/central-backend-config.json` / `%APPDATA%/MediFlow DZ/central-backend-config.json` sur chaque poste :

```json
{
  "backendUrl": "https://central.votre-clinique.dz/api/central"
}
```

Ou via variable d'environnement système :

```bash
MEDIFLOW_CENTRAL_BACKEND_URL=https://central.votre-clinique.dz/api/central
```

---

## 5. Sauvegarde, Restauration et Redémarrage

### Sauvegarde à chaud (Docker)

```bash
BACKUP_FILE="mediflow-central-$(date +%Y%m%d-%H%M%S).db"
docker compose exec -T mediflow-central-backend \
  node -e "const Database=require('better-sqlite3'); const db=new Database('/data/mediflow-central-authoritative.db'); db.backup('/tmp/backup.db').then(()=>process.exit(0))"
docker cp mediflow-central-backend:/tmp/backup.db "./$BACKUP_FILE"
docker compose exec -T mediflow-central-backend rm -f /tmp/backup.db
```

### Restauration

```bash
docker compose down
docker run --rm -v central-backend-deployment_mediflow_central_data:/data -v "$PWD":/backup alpine \
  sh -c "cp /backup/YOUR_BACKUP_FILE.db /data/mediflow-central-authoritative.db && rm -f /data/mediflow-central-authoritative.db-wal /data/mediflow-central-authoritative.db-shm"
docker compose up -d
```

### Mise à jour / Redémarrage sans perte de données

```bash
docker compose up -d --build
docker compose logs -f --tail=50
```
