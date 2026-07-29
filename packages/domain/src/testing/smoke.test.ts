import { describe, expect, it } from 'vitest';
import { createTestDatabase } from './test-database.js';

describe('migrations', () => {
  it('apply cleanly', async () => {
    const db = await createTestDatabase();
    const rows = await db.sql(`select table_name from information_schema.tables where table_schema='public' order by 1`);
    console.log(rows.map(r => r.table_name).join(', '));
    expect(rows.length).toBeGreaterThan(3);
    await db.close();
  });
});
