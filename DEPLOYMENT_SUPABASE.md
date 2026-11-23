# MediFlow DZ — Guide de Déploiement Backend Cloud Supabase

Ce guide décrit le déploiement complet du backend multi-postes de **MediFlow DZ** sur **Supabase** (PostgreSQL + RLS + Supabase Auth + Edge Functions + Realtime + Private Storage), tout en conservant le **Mode Local** 100 % fonctionnel lorsque Supabase n'est pas configuré.

> **Règle de sécurité absolue**
> L'application Electron et `central-backend-config.json` ne doivent contenir **que** `supabaseUrl` et `supabasePublishableKey` (`sb_publishable_...` / `anon`).
> **Ne placez jamais** la clé secrète (`service_role` / `sb_secret_...`) dans le code Electron, React, Preload ou `central-backend-config.json`. Elle reste exclusivement dans les variables d'environnement des Supabase Edge Functions.

---

## 1. Prérequis

- Node.js 20+
- [Supabase CLI](https://supabase.com/docs/guides/cli/getting-started) installée et à jour
- Un projet Supabase créé dans le Dashboard Supabase
- L'URL publique de votre Worker de licence commerciale (par défaut : `https://techdesk-license-api.ahmedmeraimi685.workers.dev`)

---

## 2. Déploiement de la base de données et des Edge Functions

Exécutez les commandes suivantes depuis la racine du dépôt :

```bash
# 1. Authentification Supabase CLI
supabase login

# 2. Lier le dossier local à votre projet Supabase (remplacez <PROJECT_REF>)
supabase link --project-ref <PROJECT_REF>

# 3. Appliquer le schéma PostgreSQL, les fonctions RPC atomiques, les politiques RLS et le bucket privé
supabase db push

# 4. Configurer les secrets côté serveur (Edge Functions uniquement)
supabase secrets set WORKER_LICENSE_API=https://techdesk-license-api.ahmedmeraimi685.workers.dev
# Optionnel : pour les e-mails de récupération administrateur si activé
# supabase secrets set RESEND_API_KEY=... RECOVERY_EMAIL_FROM=...

# 5. Déployer les deux Edge Functions (--no-verify-jwt car les fonctions valident les JWT elles-mêmes)
supabase functions deploy clinic-public --no-verify-jwt
supabase functions deploy clinic-api --no-verify-jwt
```

Vérifiez immédiatement le point de santé :

```bash
curl -s "https://<PROJECT_REF>.supabase.co/functions/v1/clinic-public/health" \
  -H "apikey: <YOUR_SUPABASE_PUBLISHABLE_KEY>" \
  -H "Authorization: Bearer <YOUR_SUPABASE_PUBLISHABLE_KEY>"
```

Réponse attendue : `{"status":"ok","provider":"supabase","time":"..."}`.

---

## 3. Vérification de l'isolation multi-locataires (RLS) et des tests de sécurité

1. Ouvrez **SQL Editor** dans votre Supabase Dashboard (ou utilisez un rôle administrateur dans une transaction annulée).
2. Exécutez le contenu de `supabase/tests/rls_isolation_test.sql`.
3. Le script s'exécute dans une transaction annulée en fin de test (`ROLLBACK`) et vérifie :
   - Blocage complet de `anon` sur toutes les tables cliniques, `clinic_member_sessions` et le bucket `clinic-attachments`.
   - Aucune fuite de données entre Clinique A et Clinique B sous rôle `authenticated`.
   - Validation obligatoire de l'appareil actif lié au membre (`clinic_devices`) dans les 5 fonctions RLS (`current_clinic_id`, `current_member_id`, `current_member_role`, `is_active_clinic_member`, `is_clinic_admin`) : blocage immédiat d'un poste révoqué, inactif ou réaffecté à un autre employé.
   - Blocage des écritures client directes et restriction des colonnes sensibles (`legacy_password_hash`, `legacy_password_salt`, `internal_auth_email`) sur `clinic_members`.

Pour exécuter la validation complète en local et contre un environnement de staging Supabase :

```bash
npm install
npm run lint
npm run typecheck:supabase
npm run test:users
npm run test:clinic-licensing
npm run test:supabase
npm run test:supabase-session-security
npm run test:three-computers

# Test multi-postes sur un projet Supabase Staging réel (affiche SKIPPED si les variables sont absentes)
export MEDIFLOW_STAGING_SUPABASE_URL="https://<STAGING_PROJECT_REF>.supabase.co"
export MEDIFLOW_STAGING_SUPABASE_PUBLISHABLE_KEY="sb_publishable_..."
export MEDIFLOW_STAGING_LICENSE_KEY="MFDZ-STAGING-..."
npm run test:supabase-multidevice
```

---

## 4. Configuration et empaquetage de l'application Windows Electron

> Ne modifiez plus manuellement `central-backend-config.json` avec vos valeurs de production dans Git. L'empaquetage de production génère automatiquement `build-resources/central-backend-config.json` lors de la phase de préparation avant de compiler et créer l'installateur Windows.

### Empaquetage Production Multi-Postes (Supabase Cloud / Staging)

```bash
export MEDIFLOW_SUPABASE_URL="https://<PROJECT_REF>.supabase.co"
export MEDIFLOW_SUPABASE_PUBLISHABLE_KEY="sb_publishable_..."

npm install
npm run lint
npm run typecheck:supabase
npm run test:central-config
npm run test:supabase
npm run test:supabase-session-security
node scripts/prepare-supabase-config.cjs
npm run build
npx electron-builder --win
```

Ce flux exécute `scripts/prepare-supabase-config.cjs`, valide les valeurs publiques (refuse les placeholders, HTTP non-HTTPS et toute clé `sb_secret_` / `service_role`), écrit `build-resources/central-backend-config.json` (ignoré par Git), compile l'application puis génère `release/MediFlow-DZ-Setup.exe`.

### Empaquetage Mode Express / Hors-Ligne

```bash
# Mode local SQLite hors-ligne autonome :
npm run electron:dist:local

# Mode serveur central Express :
export MEDIFLOW_CENTRAL_BACKEND_URL="https://<YOUR_CENTRAL_SERVER>/api/central"
npm run electron:dist
```

---

## 5. Scénario multi-postes (1 Licence = 1 Clinique = N Ordinateurs)

### Ordinateur 1 — Administrateur Principal (PC1)
1. Installez et lancez MediFlow DZ.
2. Saisissez votre clé de licence commerciale (`MFDZ-...`).
   - `clinic-public/license/activate` appelle le Worker Cloudflare (`/activate` avec le `deviceId` unique de PC1) -> détecte qu'aucune clinique n'existe sur Supabase -> retourne `isNewClinic: true, requiresClinicSetup: true` et un jeton `setupAuthorizationToken`.
3. Complétez l'assistant de configuration (`FirstRunSetupWizard`) : création de **1 clinique** dans Supabase + compte `ADMIN` dans Supabase Auth + enregistrement de PC1 dans `clinic_devices`.
4. Dans **Gestion des Utilisateurs**, créez les comptes des employés (`DOCTOR`, `SECRETARY`, etc.).

### Ordinateur 2, 3, ... — Postes Secrétaire / Médecins (PC2, PC3...)
1. Installez MediFlow DZ empaqueté avec la **même configuration Supabase**. Chaque poste génère son propre identifiant persistant `TECHDESK-DZ-<uuid>` dans `%APPDATA%/MediFlow DZ/license-config.json`.
2. Saisissez la **même clé de licence commerciale** :
   - `clinic-public/license/activate` appelle le Worker (`/activate` avec le `deviceId` du poste) et détecte la clinique existante dans Supabase.
   - Retourne `{ valid: true, isExistingClinic: true, isNewClinic: false, requiresClinicSetup: false, requiresEmployeeLogin: true, isDeviceRegistered: false, clinic }`.
   - Aucune nouvelle clinique n'est créée, et le poste n'est pas encore enregistré dans `clinic_devices`.
3. L'écran demande à l'employé de se connecter avec ses propres identifiants créés sur PC1 (l'assistant `FirstRunSetupWizard` est bloqué ; cliquer sur *« Utiliser une autre clé de licence »* réinitialise proprement la licence sans ouvrir l'assistant de configuration).
4. Lors de la connexion (`clinic-public/auth/login`), le serveur vérifie la licence, valide l'employé, lie la session JWT au `deviceId`, enregistre/active le poste dans `clinic_devices`, puis télécharge la base de la clinique et ouvre le canal **Supabase Realtime**.
5. Sur un redémarrage ultérieur ou un changement d'employé sur le même PC, le même enregistrement `clinic_devices` est réutilisé (`registered_at` conservé, aucun doublon).

### Conflits, RBAC et Révocation d'appareil
- **Conflits simultanés (OCC)** : en cas de modification parallèle sur deux PC, l'Edge Function renvoie `409 Conflict`, et `SupabaseSyncClient` fusionne les deux états par `updatedAt` + tombstones de suppression avant de relancer la synchronisation atomique.
- **RBAC** : `SECRETARY` est bloqué côté serveur si le payload modifie `consultations`, `prescriptions` ou `users`.
- **Révocation** : un appareil révoqué depuis **À propos & Licence / Appareils** est immédiatement bloqué côté serveur et déconnecté en temps réel via Supabase Realtime (`device_revoked`).
- **Limite d'appareils du Worker** : consultez `docs/CLOUDFLARE_LICENSE_WORKER_MULTI_DEVICE_REQUIREMENTS.md` pour vérifier la configuration multi-appareils de votre Worker Cloudflare externe.

---

## 6. Migration d'un cabinet existant (Mode Local → Supabase Cloud)

Pour un médecin utilisant déjà MediFlow DZ en local sans perdre ses dossiers :

1. Connectez-vous en tant que `ADMIN`.
2. Ouvrez **Paramètres → Sauvegarde & Données → Synchronisation Cloud Supabase & Migration Multi-Postes**.
3. Saisissez `supabaseUrl` et `supabasePublishableKey` puis cliquez sur **Prévisualiser la migration**.
   - Vérifie qu'aucune clinique n'existe déjà sur Supabase pour cette licence (protection anti-écrasement).
   - Affiche le récapitulatif local (patients, consultations, ordonnances, rendez-vous, imageries, comptes).
4. Confirmez votre identifiant et mot de passe administrateur puis cliquez sur **Migrer vers Supabase Cloud**.
   - Une sauvegarde complète automatique (JSON + copie `.db` SQLite) est écrite dans `%APPDATA%/MediFlow DZ/pre-supabase-migration-backups/` **avant** toute mutation.
   - Tous les enregistrements et IDs existants sont migrés atomiquement (`migrate_existing_clinic_tx`), les imageries base64 sont transférées vers Supabase Storage privé, et les employés conservent leur accès avec bascule transparente vers Supabase Auth à leur première connexion cloud.
5. Redémarrez la session en Mode Cloud pour activer la synchronisation temps réel sur le réseau du cabinet.
