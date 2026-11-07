# Implementation Plan — TechDesk DZ Complete Arabic Localization Sweep

Exhaustive, mandatory source-code sweep and implementation to ensure **100% full Arabic interface coverage** across every module, screen, modal, table column, status badge, notification, form label, chart tooltip, and generated message in TechDesk DZ, with zero silent fallbacks to French.

## User Review & Critical Decisions

> [!IMPORTANT]
> The localization system utilizes standard React Context (`LanguageContext`) paired with centralized translation dictionaries (`src/i18n/translations.ts`). No user business data (product names, sales records, customer data, repair descriptions) will be modified.

- **Confirmed Decision 1**: **Exhaustive Centralized Dictionary Enforcement** — Every user-facing UI string across all 13 module directories (`dashboard`, `pos`, `products`, `sav`, `sales`, `purchases`, `customers`, `suppliers`, `receivables`, `expenses`, `reports`, `settings`, `common`) will be mapped to clean translation keys in `translations.ts` for both French (`fr`) and Arabic (`ar`).
- **Confirmed Decision 2**: **Automated Key Completeness Safeguard** — Add a lightweight verification test or key-auditing utility (`src/i18n/i18nValidator.ts` / test runner) that dynamically checks that every referenced translation key exists in both `fr` and `ar` dictionaries, throwing descriptive warnings or failing lint/build if any Arabic key is missing or falls back silently to French.
- **Confirmed Decision 3**: **Dynamic RTL & LTR Bi-directional Rules** — Maintain right-to-left (`dir="rtl"`) layout rendering when Arabic is active while preserving left-to-right (`dir="ltr"`) formatting for technical identifiers (IMEIs, barcodes, SKUs, ticket numbers, phone numbers, numeric currency displays).

---

## 1. Overview & Core Concept

TechDesk DZ is a point-of-sale and repair shop ERP application tailored for Algerian electronics and computer repair businesses. The application must support **100% complete Arabic localization** alongside French.

### Key Capabilities:
- Instant UI translation toggle between Français (`fr`) and العربية (`ar`) from top bar or settings, persisting in local storage / SQLite settings.
- 100% Arabic coverage for every dialog, error toast, form field, status mapping, filter option, chart axis, table column, and print template.
- Strict anti-fallback mechanism ensuring no French string is rendered when Arabic is active.

---

## 2. User Experience & Visual Design

### Key User Flows:
1. **Language Switch**:
   - User clicks `العربية` in the language switcher (TopBar or Settings).
   - Document `dir="rtl"` and `lang="ar"` immediately update without page reload.
   - All navigation tabs, table headers, action buttons, form placeholders, status badges, and dynamic alerts render in clean Modern Standard Arabic.
2. **Module Navigation & Data Entry**:
   - Every module (POS, Inventory, SAV/Repairs, Receivables, Reports, Expenses) renders 100% localized Arabic field labels, tooltips, empty states, and validation messages.
   - Numerical data, prices, barcodes, and serial numbers retain `font-mono tabular-nums ltr` orientation for optimal scannability.

### Visual Identity & Theme Alignment:
- **Directionality**: Smooth RTL layout transition for grid columns, flex distributions, icons, and drawer offsets.
- **Typography**: Clean, high-legibility Modern Standard Arabic typography with tabular numbers for currency (`DZD`) and dates (`ar-DZ`).
- **Preserved Identity**: Dark slate navigation (`bg-slate-900`), blue primary CTA accents (`bg-blue-600`), green/amber/red status badges with explicit Arabic labels.

---

## 3. Key Technical Decisions & Strategy

```
┌────────────────────────────────────────────────────────────────────────┐
│                        LanguageContext State                           │
│                 (language: 'fr' | 'ar', dir: 'ltr' | 'rtl')           │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│               Centralized Dictionaries (translations.ts)                │
│    • fr: { 'pos.title': 'Caisse...', 'common.save': 'Enregistrer' }    │
│    • ar: { 'pos.title': 'شباك...', 'common.save': 'حفظ' }            │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│                      UI Component Hierarchy                            │
│  ├── TopBar & Sidebar (Nav links, search placeholders, action buttons) │
│  ├── POSView & Cart (Search, item list, payment methods, receipts)     │
│  ├── ProductsView (Forms, stock adjustment modals, barcode labels)     │
│  ├── SAVView (Repair tickets, status selectors, diagnostic notes)      │
│  ├── ReceivablesView (Debt balances, collection dialogs)               │
│  ├── ReportsView (KPI cards, period selectors, chart legends)          │
│  └── Common Modals & Print Templates (Receipts, invoices, labels)      │
└────────────────────────────────────────────────────────────────────────┘
```

### Architectural Tasks:

1. **Exhaustive Codebase Audit & Sweep**:
   - Check all source files in `src/components/`, `src/utils/`, and `src/services/` for literal French strings in JSX, placeholders, default option arrays, status formatters, and alert/confirm calls.
   - Ensure `getRepairStatusLabel`, `getSaleStatusLabel`, `calculateSaleGrossMargin`, and helper formatters receive `t` function or use localized dictionary keys.

2. **Completeness & Validator Safeguard**:
   - Create `src/i18n/validator.test.ts` / validation script to verify key symmetry between `fr` and `ar`.
   - Ensure missing keys raise explicit errors in developer tests rather than silent fallbacks.

3. **Shared Components & Nested Modals**:
   - Verify `BarcodeLabelModal`, `PrintModal`, `Modal`, `CustomerForm`, `SupplierForm`, `ExpenseModal`, `CashSessionModal`, and `Receipt` print templates draw strings exclusively from `t()`.

---

## 4. Verification & Testing Plan

### Automated Checks:
1. `npm run lint` (`tsc --noEmit`): Verify zero TypeScript errors across all updated component signatures.
2. `npm run test` or internal i18n key audit script: Ensure 100% key parity between `fr` and `ar` dictionaries.
3. `npm run build`: Verify production bundle compiles cleanly.

### Manual Verification Checklist:
- Toggle between French and Arabic across all top-level tabs.
- Verify status badges on POS, SAV, Sales, and Receivables render localized Arabic labels.
- Verify empty states, modal titles, form placeholders, and button actions render in Arabic when `ar` is active.
