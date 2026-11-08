/**
 * MediFlow DZ — Central Auto-Updater Configuration
 *
 * ============================================================================
 * CRITICAL ARCHITECTURAL WARNING FOR CUSTOMIZED / CLIENT-SPECIFIC BUILDS:
 * ============================================================================
 * Standard automatic updates are delivered from the central GitHub repository:
 *   Repository: mediflow-dz/mediflow-dz
 *   Platform:   Windows x64 (NSIS)
 *
 * Client-specific customized copies MUST:
 *   1. Either set `enabled: false` to completely disable the auto-updater so that
 *      standard public releases do not overwrite custom features, OR
 *   2. Be configured with their own dedicated, private release feed (owner/repo)
 *      specifically maintained and built for that customer.
 *
 * A customized build MUST NEVER silently receive the standard build, otherwise
 * it will overwrite the installation and permanently lose all custom modules,
 * tailor-made workflows, bespoke hardware bridges, and client-specific business logic.
 * ============================================================================
 */

const updateConfig = {
  // Master toggle for auto-updater.
  // Set to false for client-specific / customized builds to prevent standard updates.
  enabled: false,

  // GitHub repository hosting standard MediFlow DZ releases
  provider: 'github',
  owner: 'mediflow-dz',
  repo: 'mediflow-dz',

  // Periodic background update check interval (milliseconds): 6 hours
  checkIntervalMs: 6 * 60 * 60 * 1000,

  // Initial delay after main window has finished loading before first background check
  initialCheckDelayMs: 10 * 1000,
};

module.exports = updateConfig;
