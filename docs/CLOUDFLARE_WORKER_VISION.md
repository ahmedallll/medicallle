# Déploiement du Service Backend Multimodal Vision (Cloudflare Worker)

Le service IA externe `https://techdesk-ai-api.ahmedmeraimi685.workers.dev` gère les requêtes de chat textuel et d'analyse visuelle pour MediFlow DZ.

## Architecture des Endpoints

1. **`POST /chat`**
   - Requête: `{ message: string, history: Array<{ role: string, content: string }> }`
   - Réponse: `{ reply: string }`
   - Utilisé pour les questions administratives générales sur le cabinet médical.

2. **`POST /vision/analyze`**
   - Requête:
     ```json
     {
       "category": "patients",
       "images": [
         {
           "name": "liste_patients_test_mediflow.png",
           "type": "image/png",
           "base64": "..."
         }
       ],
       "schema": [
         { "key": "reference", "labelFr": "Référence" },
         { "key": "lastName", "labelFr": "Nom" },
         { "key": "firstName", "labelFr": "Prénom" },
         { "key": "birthDate", "labelFr": "Date de naissance" },
         { "key": "gender", "labelFr": "Sexe" },
         { "key": "phone", "labelFr": "Téléphone" }
       ],
       "userMessage": "Analyser cette image"
     }
     ```
   - Réponse:
     ```json
     {
       "success": true,
       "category": "patients",
       "totalRows": 10,
       "rows": [
         {
           "reference": "PAT-TEST-001",
           "lastName": "BENALI",
           "firstName": "Amine",
           "birthDate": "1988-02-14",
           "gender": "M",
           "phone": "0550123456"
         }
       ]
     }
     ```

## Procédure de déploiement

1. Rendez-vous dans le dossier `worker/` :
   ```bash
   cd worker
   ```
2. Installez Wrangler si ce n'est pas déjà fait :
   ```bash
   npm install -g wrangler
   ```
3. Connectez-vous à votre compte Cloudflare :
   ```bash
   wrangler login
   ```
4. Définissez la clé API Gemini de manière sécurisée (ne jamais stocker dans le code ou l'interface) :
   ```bash
   wrangler secret put GEMINI_API_KEY
   ```
5. Déployez le worker :
   ```bash
   wrangler deploy
   ```

## Traitement Local Hors-Ligne (Fallback)

Si le worker distant n'est pas déployé ou injoignable, MediFlow DZ intègre automatiquement le moteur OCR haute précision sur le poste local (via `tesseract.js`) pour analyser les pixels de l'image et extraire les lignes de tableau sans interruption de service.
