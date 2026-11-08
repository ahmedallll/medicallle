/**
 * MediFlow DZ — Cloudflare Worker AI & Multimodal Vision Backend
 * Handles:
 *  1. POST /chat           - Medical administrative conversation
 *  2. POST /vision/analyze - Multimodal vision extraction for medical lists
 *
 * Deployment:
 *  wrangler deploy
 *  wrangler secret put GEMINI_API_KEY
 */

export interface Env {
  GEMINI_API_KEY?: string;
  AI?: any; // Cloudflare Workers AI binding if used
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    // 1. TEXT CHAT ENDPOINT
    if (url.pathname === '/chat' && request.method === 'POST') {
      try {
        const body = (await request.json()) as { message?: string; history?: any[] };
        const message = body?.message || '';
        const history = body?.history || [];

        const apiKey = env.GEMINI_API_KEY;
        if (!apiKey) {
          return new Response(
            JSON.stringify({
              reply: "Le service IA n'est pas encore configuré avec une clé API serveur (GEMINI_API_KEY).",
            }),
            { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
          );
        }

        // Call Gemini API
        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
        const contents: any[] = [];

        // Add history
        history.forEach((h: any) => {
          contents.push({
            role: h.role === 'user' ? 'user' : 'model',
            parts: [{ text: h.content || '' }],
          });
        });

        // Add current message
        contents.push({
          role: 'user',
          parts: [{ text: message }],
        });

        const geminiRes = await fetch(geminiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents,
            systemInstruction: {
              parts: [
                {
                  text: "Vous êtes l'assistant médical virtuel de MediFlow DZ en Algérie. Répondez de manière professionnelle, claire et concise aux questions sur la gestion du cabinet médical.",
                },
              ],
            },
          }),
        });

        if (!geminiRes.ok) {
          const errText = await geminiRes.text();
          return new Response(
            JSON.stringify({ error: 'Gemini API error', details: errText }),
            { status: 502, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
          );
        }

        const geminiData: any = await geminiRes.json();
        const replyText =
          geminiData?.candidates?.[0]?.content?.parts?.[0]?.text ||
          "Je n'ai pas pu générer de réponse.";

        return new Response(JSON.stringify({ reply: replyText }), {
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
        });
      } catch (err: any) {
        return new Response(
          JSON.stringify({ error: err?.message || 'Internal server error' }),
          { status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
        );
      }
    }

    // 2. DEDICATED MULTIMODAL VISION ANALYSIS ENDPOINT
    if (url.pathname === '/vision/analyze' && request.method === 'POST') {
      try {
        const body = (await request.json()) as {
          category: string;
          images: { base64: string; type: string }[];
          schema: any[];
          userMessage?: string;
        };

        const { category, images, schema, userMessage } = body;
        if (!images || images.length === 0) {
          return new Response(
            JSON.stringify({ error: 'Aucune image fournie.' }),
            { status: 400, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
          );
        }

        const apiKey = env.GEMINI_API_KEY;
        if (!apiKey) {
          return new Response(
            JSON.stringify({
              error: 'Clé API serveur GEMINI_API_KEY manquante sur le Cloudflare Worker.',
            }),
            { status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
          );
        }

        // Build vision prompt for structured extraction with two-stage table isolation
        const fieldsList = (schema || []).map((f: any) => `"${f.key}": (${f.labelFr})`).join(', ');
        const promptText = `TÂCHE CRITIQUE: Vous êtes un système de vision OCR de haute précision pour MediFlow DZ en Algérie.
Votre tâche consiste à extraire EXCLUSIVEMENT les enregistrements d'un TABLEAU MÉDICAL de type "${category}" dans l'image.

ÉTAPE 1 — DÉTECTION ET ISOLATION DU TABLEAU (STAGE A) :
1. Repérez les limites physiques du tableau principal de données (lignes de grille, en-têtes de colonnes, alignement répété des lignes).
2. Isolez la région délimitée par la ligne d'en-tête de colonnes en haut et la dernière ligne de données en bas.
3. RÈGLES STRICTES D'EXCLUSION : Ne considérez JAMAIS comme un enregistrement et ignorez totalement :
   - Les titres du document ("Liste des Patients", "Cabinet Médical", nom du médecin, logo, adresse de l'établissement).
   - Les panneaux de résumé et statistiques (ex: "Total patients: 10", "Hommes: 6, Femmes: 4", totaux, pourcentages, compteurs).
   - La ligne d'en-tête de colonnes elle-même ("N°", "Référence", "Nom", "Prénom", "Date de naissance", "Sexe", etc.).
   - Les coordonnées de contact de la clinique (téléphones fixes, emails, adresse en haut ou en bas).
   - Les tampons officiels, cachets, signatures manuscrites, codes-barres ou mentions de bas de page ("Page 1/1", "Dr. Ahmed MERAIMI").
   - La colonne "N°" (numéro d'ordre 1, 2, 3...) est un simple index de ligne : ne l'utilisez JAMAIS comme identifiant ni comme patient.

ÉTAPE 2 — EXTRACTION DES LIGNES DU TABLEAU (STAGE B) :
- Extrayez UNIQUEMENT les vraies lignes de données situées À L'INTÉRIEUR du tableau.
- Si le tableau contient 10 patients (ex: PAT-001 jusqu'à PAT-010), renvoyez EXACTEMENT ces 10 enregistrements (ni plus ni moins, JAMAIS 15).
- Pour chaque ligne, construisez un objet JSON avec les clés suivantes : ${fieldsList}.
- Si un champ est manquant ou douteux, renvoyez une chaîne vide "" sans inventer d'information.
${userMessage ? `Instruction additionnelle de l'utilisateur: ${userMessage}` : ''}

Répondez EXCLUSIVEMENT avec un tableau JSON valide contenant les objets extraits, sans balises markdown, sans texte explicatif. Exemple:
[{"reference":"PAT-001","lastName":"BENALI","firstName":"Amine","birthDate":"1988-02-14","gender":"M","phone":"0550123456","wilaya":"Alger"}]`;

        // Format parts with inline data for multimodal vision model
        const parts: any[] = [{ text: promptText }];
        for (const img of images) {
          parts.push({
            inlineData: {
              mimeType: img.type || 'image/png',
              data: img.base64,
            },
          });
        }

        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
        const geminiRes = await fetch(geminiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: {
              temperature: 0.1, // High precision for OCR/data extraction
              responseMimeType: 'application/json',
            },
          }),
        });

        if (!geminiRes.ok) {
          const errText = await geminiRes.text();
          return new Response(
            JSON.stringify({ error: 'Vision API extraction failed', details: errText }),
            { status: 502, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
          );
        }

        const geminiData: any = await geminiRes.json();
        const rawJsonText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '[]';
        let rows: any[] = [];
        try {
          rows = JSON.parse(rawJsonText);
          if (!Array.isArray(rows) && typeof rows === 'object') {
            rows = (rows as any).rows || (rows as any).records || (rows as any).patients || [rows];
          }
        } catch {
          // If response wrapped in markdown block
          const clean = rawJsonText.replace(/```(?:json)?/g, '').trim();
          rows = JSON.parse(clean);
        }

        return new Response(
          JSON.stringify({
            success: true,
            category,
            totalRows: rows.length,
            rows,
          }),
          { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
        );
      } catch (err: any) {
        return new Response(
          JSON.stringify({ error: err?.message || "Erreur lors de l'analyse visuelle" }),
          { status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
        );
      }
    }

    return new Response(JSON.stringify({ error: 'Endpoint not found.' }), {
      status: 404,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  },
};
