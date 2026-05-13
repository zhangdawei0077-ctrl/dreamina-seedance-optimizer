import { Pool } from 'pg';

export async function initDB() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(50) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        is_admin BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS prompts (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        template_id VARCHAR(50),
        original_prompt TEXT NOT NULL,
        optimized_prompt TEXT,
        submitted_prompt TEXT,
        model VARCHAR(100),
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS prompt_images (
        id SERIAL PRIMARY KEY,
        prompt_id INTEGER REFERENCES prompts(id) ON DELETE CASCADE,
        reference_tag VARCHAR(50),
        image_data TEXT,
        mime_type VARCHAR(50),
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS credits_history (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        credits INTEGER NOT NULL,
        change_amount INTEGER DEFAULT 0,
        source VARCHAR(20) DEFAULT 'api',
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_prompts_user_id ON prompts(user_id);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_prompts_created_at ON prompts(created_at DESC);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_prompt_images_prompt_id ON prompt_images(prompt_id);`);
    await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_prompt_image ON prompt_images(prompt_id, reference_tag);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_credits_user_id ON credits_history(user_id);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_credits_created_at ON credits_history(created_at DESC);`);
    await client.query(`
      CREATE TABLE IF NOT EXISTS credits_anomaly_pending (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        platform VARCHAR(20) NOT NULL DEFAULT 'dreamina',
        account_key VARCHAR(100) NOT NULL DEFAULT '',
        pending_record_id INTEGER NOT NULL REFERENCES credits_history(id) ON DELETE CASCADE,
        base_credits INTEGER NOT NULL,
        pending_credits INTEGER NOT NULL,
        pending_change INTEGER NOT NULL,
        threshold INTEGER NOT NULL DEFAULT 5000,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW(),
        UNIQUE(user_id, platform, account_key)
      );
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_credits_anomaly_scope ON credits_anomaly_pending(user_id, platform, account_key);`);

    await client.query(`
      CREATE TABLE IF NOT EXISTS groups (
        id SERIAL PRIMARY KEY,
        name VARCHAR(100) UNIQUE NOT NULL,
        leader_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_groups_leader_id ON groups(leader_id);`);

    await client.query(`
      CREATE TABLE IF NOT EXISTS daily_workload (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
        record_date DATE NOT NULL,
        img_count INTEGER DEFAULT 0,
        video_seconds INTEGER DEFAULT 0,
        note TEXT,
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMP DEFAULT NOW(),
        UNIQUE(user_id, record_date)
      );
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_workload_user_date ON daily_workload(user_id, record_date DESC);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_workload_group_date ON daily_workload(group_id, record_date DESC);`);

    // Migrations
    await client.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='users' AND column_name='is_leader') THEN
          ALTER TABLE users ADD COLUMN is_leader BOOLEAN NOT NULL DEFAULT FALSE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='users' AND column_name='group_id') THEN
          ALTER TABLE users ADD COLUMN group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL;
        END IF;
      END $$
    `);
    await client.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='credits_history' AND column_name='dreamina_account') THEN
          ALTER TABLE credits_history ADD COLUMN dreamina_account VARCHAR(100);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='credits_history' AND column_name='dreamina_account_name') THEN
          ALTER TABLE credits_history ADD COLUMN dreamina_account_name VARCHAR(100);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='credits_history' AND column_name='is_transfer') THEN
          ALTER TABLE credits_history ADD COLUMN is_transfer BOOLEAN DEFAULT FALSE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='credits_history' AND column_name='credit_type') THEN
          ALTER TABLE credits_history ADD COLUMN credit_type VARCHAR(20) DEFAULT 'other';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='users' AND column_name='real_name') THEN
          ALTER TABLE users ADD COLUMN real_name VARCHAR(50);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='credits_history' AND column_name='platform') THEN
          ALTER TABLE credits_history ADD COLUMN platform VARCHAR(20) DEFAULT 'dreamina';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='users' AND column_name='is_deleted') THEN
          ALTER TABLE users ADD COLUMN is_deleted BOOLEAN NOT NULL DEFAULT FALSE;
        END IF;
      END $$
    `);

    await client.query(`CREATE INDEX IF NOT EXISTS idx_credits_platform ON credits_history(platform);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_users_active ON users(id) WHERE is_deleted = FALSE;`);

    await client.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='daily_workload' AND column_name='updated_at') THEN
          ALTER TABLE daily_workload ADD COLUMN updated_at TIMESTAMP DEFAULT NOW();
        END IF;
      END $$
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS app_settings (
        key VARCHAR(100) PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW()
      );
    `);
    await client.query(`
      INSERT INTO app_settings (key, value) VALUES ('detection_interval', '30')
      ON CONFLICT (key) DO NOTHING;
    `);
    await client.query(`
      INSERT INTO app_settings (key, value) VALUES
        ('credit_type_dreamina', 'video'),
        ('credit_type_libtv', 'video'),
        ('credit_type_lovart', 'video')
      ON CONFLICT (key) DO NOTHING;
    `);

    console.log('Database tables initialized.');
  } finally {
    client.release();
    await pool.end();
  }
}
