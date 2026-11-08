# Implementation Plan: AI-Assisted Medical Data Import

## 1. Objective
Enable doctors and staff to upload images (screenshots/photos) of medical lists for intelligent extraction, review, and import into MediFlow DZ.

## 2. Scope
-   **Frontend**: Extend `AIAssistantModal.tsx` with image upload, preview, list type selection, and results display.
-   **AI Interaction**: Add structured image analysis endpoint and privacy consent workflow.
-   **Backend (Storage)**: Implement batch import methods in `StorageRepository` to persist approved data.
-   **Security**: Implement role-based access control (RBAC) and data sanitization for all imports.

## 3. Workflow
1.  **Attach**: User uploads one or more images in the AI assistant.
2.  **Configure**: User selects the target list type (e.g., Patient List, Consultation List).
3.  **Consent**: User explicitly accepts the privacy notice regarding handling of sensitive data.
4.  **Analyze**: Frontend sends images + type to `https://techdesk-ai-api.ahmedmeraimi685.workers.dev/vision/analyze`.
5.  **Review**: Assistant displays editable results with confidence indicators.
6.  **Correct**: User edits, deletes, or adds records as needed.
7.  **Import**: User clicks "Accepter et importer". Backend validates and imports data into SQLite.

## 4. Technical Requirements
-   **Endpoints**:
    -   `POST /vision/analyze`: Multimodal AI processing.
-   **Persistence**: Secure batch transactions in `StorageRepository`.
-   **Localization**: Complete I18n for all new UI elements (FR/AR).

## 5. Security & Privacy
-   No PII/Sensitive data exposure in logs.
-   Explicit user confirmation before external transmission.
-   Draft-only import for clinical records.
-   Strict RBAC enforcement in import handlers.

## 6. Table-Only Intelligent Analysis Implementation (Completed)
- **Stage A (Table Boundary Isolation)**: Implemented `isolateTableRegion` to identify table header keywords and termination markers (summary counts, stamps, signatures, footers, page counts). Discards all text outside the table grid.
- **Stage B (Data Row Extraction & Schema Mapping)**: Implemented category-specific parsers (`patients`, `consultations`, `appointments`, `prescriptions`, `documents`, `payments`, `medicines`, `acts`).
- **Strict Negative Constraints**: Excluded titles, clinic logos/headers, summary panels (e.g. "Total patients: 10"), column headers, stamps, and signatures from being extracted as records. Strips `N°` column so row indices are never mistaken for patient identifiers.
- **Full Screen UI**: Replaced modal popup padding with a dedicated full-screen window (`fixed inset-0 w-screen h-screen`) for comfortable table reviewing and editing.
- **Icon-Only Launcher**: Cleaned the TopBar AI Assistant trigger to display only the Bot icon without text.
- **Verification**: Built and verified test suite `scripts/test-vision-extraction.ts` integrated into `npm test` confirming exactly 10 patient records detected for references `PAT-001` through `PAT-010`.
