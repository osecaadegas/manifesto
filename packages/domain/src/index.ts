/**
 * @manifesto/domain
 *
 * Business rules shared by every client. Nothing in this package touches
 * React, the DOM or a specific database driver, so the future React Native
 * application can depend on it unchanged.
 *
 * Enforcement of these rules lives in the database (RLS + SECURITY DEFINER
 * functions). This package exists so the interface can anticipate the
 * outcome and explain it, never to replace the server-side check.
 */
export * from './permissions.js';
export * from './task-lifecycle.js';
export * from './scales.js';
export * from './schemas.js';
export * from './errors.js';
