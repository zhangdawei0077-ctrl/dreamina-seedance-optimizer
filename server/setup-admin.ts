import { Pool } from 'pg';
import * as bcrypt from 'bcrypt';
import * as dotenv from 'dotenv';

dotenv.config();

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });

  console.log('清空本地数据库...');

  // 按外键依赖顺序清空
  await pool.query('DELETE FROM credits_anomaly_pending');
  await pool.query('DELETE FROM credits_history');
  await pool.query('DELETE FROM prompt_images');
  await pool.query('DELETE FROM prompts');
  await pool.query('DELETE FROM daily_workload');
  await pool.query('DELETE FROM users WHERE is_deleted = TRUE');
  await pool.query('UPDATE users SET group_id = NULL');
  await pool.query('DELETE FROM groups');
  await pool.query('DELETE FROM users');
  await pool.query('DELETE FROM app_settings');

  console.log('数据库已清空。');

  // 重置序列
  await pool.query("ALTER SEQUENCE users_id_seq RESTART WITH 1");
  await pool.query("ALTER SEQUENCE groups_id_seq RESTART WITH 1");
  await pool.query("ALTER SEQUENCE prompts_id_seq RESTART WITH 1");
  await pool.query("ALTER SEQUENCE prompt_images_id_seq RESTART WITH 1");
  await pool.query("ALTER SEQUENCE credits_history_id_seq RESTART WITH 1");
  await pool.query("ALTER SEQUENCE credits_anomaly_pending_id_seq RESTART WITH 1");
  await pool.query("ALTER SEQUENCE daily_workload_id_seq RESTART WITH 1");

  // 重新初始化 app_settings 默认值
  await pool.query(`
    INSERT INTO app_settings (key, value) VALUES
      ('detection_interval', '30'),
      ('credit_type_dreamina', 'video'),
      ('credit_type_libtv', 'video'),
      ('credit_type_lovart', 'video')
    ON CONFLICT (key) DO NOTHING
  `);

  console.log('创建管理员账号...');

  const hash = await bcrypt.hash('admin123', 10);
  await pool.query(
    `INSERT INTO users (username, password_hash, real_name, is_admin, is_leader, created_at)
     VALUES ($1, $2, $3, TRUE, TRUE, NOW())`,
    ['admin', hash, '管理员'],
  );

  console.log('');
  console.log('================================');
  console.log('  管理员账号创建成功！');
  console.log('  用户名: admin');
  console.log('  密码:   admin123');
  console.log('================================');
  console.log('');

  await pool.end();
}

main().catch((err) => {
  console.error('失败:', err.message);
  process.exit(1);
});
