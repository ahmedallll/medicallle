-- Incremental Migration 0002: Introduce Commercial Product Editions
-- Safe, non-destructive migration preserving all existing D1 licenses & device activations.
-- Existing licenses without an explicit edition default cleanly to 'MULTI_USER' (MediFlow DZ CLINIC).

ALTER TABLE licenses
  ADD COLUMN edition TEXT NOT NULL DEFAULT 'MULTI_USER'
  CHECK (edition IN ('SINGLE_USER', 'MULTI_USER'));

UPDATE licenses
  SET edition = 'MULTI_USER'
  WHERE edition IS NULL OR TRIM(edition) = '';

CREATE INDEX IF NOT EXISTS idx_licenses_edition_status
  ON licenses (edition, status);
