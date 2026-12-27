import { pool } from './db.js';

// Adds columns that came after the database was first set up. Safe to run every start.
export async function migrate() {
  await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS fulfilment VARCHAR(10)
                    CHECK (fulfilment IN ('DELIVERY', 'PICKUP'))`);
}
