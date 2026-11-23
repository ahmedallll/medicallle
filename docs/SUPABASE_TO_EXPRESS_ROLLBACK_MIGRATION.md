# MediFlow DZ — Plan de Rollback & Migration (Supabase → SQLite + Express Central Backend)

Ce guide décrit la procédure sécurisée pour basculer une clinique ou un parc multi-postes MediFlow DZ depuis Supabase vers l'architecture originale **SQLite (`better-sqlite3`) + Serveur Central Express (`centralBackend.cjs`)**.

> **Note :** Les migrations et Edge Functions historiques dans `supabase/` sont conservées en lecture seule comme archive de référence. L'application desktop en production ne dépend plus de Supabase (`@supabase/supabase-js` et `ws` ont été retirés du runtime).

---

## 1. Architecture Cible Après Rollback

| Mode | Condition d'activation | Stockage | Authentification | Licences |
|---|---|---|---|---|
| **LOCAL MODE** | `central-backend-config.json` non configuré / placeholder / `--offline` | SQLite local (`electron/database.cjs`) | Authentification locale (`electron/auth.cjs`) | Worker Cloudflare direct (`/activate`, `/verify`, grâce 24h) |
| **REMOTE CLINIC MODE** | `backendUrl` configuré (se terminant par `/api/central`) | Serveur Central Express (`centralBackend.cjs`) + cache SQLite local synchronisé (`ClinicSyncClient`) | Comptes centralisés dans `central_users` via Express (fail-closed si serveur injoignable) | Validation centralisée via Express → Worker Cloudflare |

---

## 2. Étape 1 — Sauvegarde & Export des Données Supabase Existantes

Si des cliniques ont déjà utilisé la version Supabase :

1. **Depuis un poste Windows déjà connecté à Supabase (avant mise à jour)** :
   - Ouvrez **Paramètres → Sauvegarde & Restauration → Exporter une sauvegarde JSON complète**.
   - Vérifiez que le fichier `.json` exporté contient bien `settings`, `patients`, `consultations`, `prescriptions`, `appointments`, `waitingQueue`, `medicalDocuments`, `medicalActs`, `billingRecords`, `internalMessages`, `users`, `patientMedicalHistories`, `patientVitalEntries`, `clinicalTemplates`, `medicalAttachments`, `labCatalogues` et `labPanels`.
2. **Ou export direct depuis PostgreSQL / Storage Supabase (côté serveur)** :
   - Exportez les lignes de `clinic_data.database_json`, `clinics`, `clinic_members` et `clinic_devices` via `pg_dump` ou SQL Editor pour archivage.
   - Si des pièces jointes étaient stockées hors ligne dans le bucket `clinic-attachments`, téléchargez-les et ré-importez-les ou conservez les `dataUrl` dans `medicalAttachments`.

---

## 3. Étape 2 — Déploiement du Serveur Central Express (VPS)

Sur votre VPS Linux (Docker recommandé) :

```bash
cd central-backend-deployment
cp .env.production.example .env
# Ajustez PORT, CORS_ALLOW_ORIGIN ou MEDIFLOW_CENTRAL_DB_PATH si besoin
docker compose up -d --build
```

Vérifiez l'état :

```bash
curl -fsS http://127.0.0.1:8080/health
curl -fsS http://127.0.0.1:8080/api/central/health
```

Configurez ensuite votre reverse proxy **HTTPS** (Nginx `nginx.conf.example` ou Caddy `Caddyfile.example`) avec une limite de corps d'au moins `50MB` (`client_max_body_size 50M`).

---

## 4. Étape 3 — Bascule des Postes Clients

### Cas A : Clinique Mono-Poste (Mode Local)
- Aucune configuration serveur requise. L'application utilise par défaut la base SQLite locale (`mediflow.sqlite`).
- Si un ancien fichier `userData/central-backend-config.json` contenait des clés Supabase, `electron/central-config.cjs` l'ignore proprement et démarre en **Mode Local**.
- Vous pouvez restaurer votre sauvegarde `.json` depuis **Paramètres → Sauvegarde & Restauration**.

### Cas B : Clinique Multi-Postes (Mode Serveur Central Express)
1. Sur le poste principal contenant déjà la base SQLite locale :
   - Ouvrez **Paramètres → Sauvegarde → Synchronisation Serveur Central & Migration Multi-Postes**.
   - Saisissez l'URL HTTPS de votre serveur central se terminant par `/api/central` (ex. `https://central.votre-clinique.dz/api/central`).
   - Cliquez sur **Prévisualiser la migration**, vérifiez les compteurs puis validez avec vos identifiants **ADMIN** locaux.
   - Une sauvegarde locale automatique (`sqlite` + `json`) ainsi qu'une sauvegarde centrale avant écriture sont créées automatiquement.
2. Sur les postes secondaires (Médecin, Secrétaire) :
   - Installez le build packagé avec `MEDIFLOW_CENTRAL_BACKEND_URL=https://central.votre-clinique.dz/api/central npm run electron:release` **ou** déployez `central-backend-config.json` dans `resources/`.
   - Entrez la **même clé de licence commerciale**, puis connectez l'employé avec les identifiants créés par l'administrateur.

---

## 5. Checklist de Vérification Post-Rollback

- [ ] `GET /health` et `GET /api/central/health` renvoient `{ "status": "ok" }`.
- [ ] Aucun paquet `@supabase/supabase-js` ou `ws` dans les dépendances de production.
- [ ] Mode Local vérifié hors-ligne (création clinique, login ADMIN, persistance SQLite après redémarrage).
- [ ] Mode Serveur Central vérifié sur plusieurs postes avec une licence unique, création d'employés (`DOCTOR` / `SECRETARY`), synchronisation bidirectionnelle, suppression par tombstones et révocation de poste.
- [ ] Coupure du serveur central en Mode Distant : l'application bloque proprement l'accès sans basculer silencieusement vers une base locale isolée.
