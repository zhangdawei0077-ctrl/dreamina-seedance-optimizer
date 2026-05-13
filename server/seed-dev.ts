import { Pool } from 'pg';
import * as bcrypt from 'bcrypt';
import * as dotenv from 'dotenv';

dotenv.config();

async function seed() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();

  try {
    // Admin user (id=1, matches DEV_USER in auth guard)
    const adminHash = await bcrypt.hash('admin123', 10);
    await client.query(`
      INSERT INTO users (id, username, password_hash, real_name, is_admin, is_leader)
      VALUES (1, 'admin', $1, '管理员', true, false)
      ON CONFLICT (id) DO UPDATE SET username='admin', is_admin=true, is_leader=false
    `, [adminHash]);

    // Groups
    await client.query(`
      INSERT INTO groups (id, name) VALUES (1, '内容创作组'), (2, '视频制作组'), (3, 'AI 研究组')
      ON CONFLICT (id) DO NOTHING
    `);

    // Regular users
    const users = [
      { username: 'zhangsan', realName: '张三', groupId: 1, isLeader: true },
      { username: 'lisi', realName: '李四', groupId: 1, isLeader: false },
      { username: 'wangwu', realName: '王五', groupId: 2, isLeader: true },
      { username: 'zhaoliu', realName: '赵六', groupId: 2, isLeader: false },
      { username: 'sunqi', realName: '孙七', groupId: 3, isLeader: true },
      { username: 'zhouba', realName: '周八', groupId: 3, isLeader: false },
    ];

    for (const u of users) {
      const hash = await bcrypt.hash('123456', 10);
      await client.query(`
        INSERT INTO users (username, password_hash, real_name, group_id, is_leader)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (username) DO NOTHING
      `, [u.username, hash, u.realName, u.groupId, u.isLeader]);
    }

    // Set group leaders
    await client.query(`UPDATE groups SET leader_id = (SELECT id FROM users WHERE username='zhangsan') WHERE name='内容创作组'`);
    await client.query(`UPDATE groups SET leader_id = (SELECT id FROM users WHERE username='wangwu') WHERE name='视频制作组'`);
    await client.query(`UPDATE groups SET leader_id = (SELECT id FROM users WHERE username='sunqi') WHERE name='AI 研究组'`);

    // Credits history — simulate 7 days of data
    const now = new Date();
    const platforms = ['dreamina', 'libtv', 'lovart'];
    const creditTypes = ['video', 'image'];

    for (let day = 6; day >= 0; day--) {
      const date = new Date(now);
      date.setDate(date.getDate() - day);

      const allUsers = await client.query('SELECT id FROM users');
      for (const user of allUsers.rows) {
        for (const platform of platforms) {
          const baseCredits = 500 + Math.floor(Math.random() * 3000);
          let prevCredits = baseCredits;
          const recordsPerDay = Math.floor(Math.random() * 4) + 2;

          for (let r = 0; r < recordsPerDay; r++) {
            const hour = 9 + Math.floor(Math.random() * 12);
            const minute = Math.floor(Math.random() * 60);
            const ts = new Date(date);
            ts.setHours(hour, minute, 0, 0);

            const used = Math.floor(Math.random() * 200) + 20;
            const newCredits = Math.max(0, prevCredits - used);
            const change = -(used);
            const ct = creditTypes[Math.floor(Math.random() * creditTypes.length)];

            await client.query(`
              INSERT INTO credits_history (user_id, credits, change_amount, source, platform, credit_type, created_at)
              VALUES ($1, $2, $3, 'dom', $4, $5, $6)
            `, [user.id, newCredits, change, platform, ct, ts]);

            prevCredits = newCredits;
          }
        }
      }
    }

    // Prompts
    const promptTemplates = ['image-general-optimize', 'video-general-optimize'];
    const samplePrompts = [
      '一只可爱的猫咪在花园里玩耍',
      '未来科技城市的全景图，霓虹灯闪烁',
      '一个女孩在樱花树下弹钢琴',
      '太空飞船穿越星云的壮观场景',
      '古代中国的山水画风格动画',
    ];

    for (let i = 0; i < 20; i++) {
      const userId = 2 + Math.floor(Math.random() * 6);
      const templateId = promptTemplates[Math.floor(Math.random() * promptTemplates.length)];
      const original = samplePrompts[Math.floor(Math.random() * samplePrompts.length)];
      const optimized = original + '，4K超清画质，电影级光影效果，专业构图';
      const ts = new Date(now);
      ts.setHours(ts.getHours() - Math.floor(Math.random() * 72));

      await client.query(`
        INSERT INTO prompts (user_id, template_id, original_prompt, optimized_prompt, model, created_at)
        VALUES ($1, $2, $3, $4, 'doubao-seed-2-0-pro', $5)
      `, [userId, templateId, original, optimized, ts]);
    }

    // Daily workload
    for (let day = 6; day >= 0; day--) {
      const date = new Date(now);
      date.setDate(date.getDate() - day);
      const dateStr = date.toISOString().slice(0, 10);

      const allUsers = await client.query('SELECT id, group_id FROM users WHERE is_admin = false');
      for (const user of allUsers.rows) {
        await client.query(`
          INSERT INTO daily_workload (user_id, group_id, record_date, img_count, video_seconds, note, created_by)
          VALUES ($1, $2, $3, $4, $5, $6, 1)
          ON CONFLICT (user_id, record_date) DO NOTHING
        `, [
          user.id, user.group_id, dateStr,
          Math.floor(Math.random() * 30) + 5,
          Math.floor(Math.random() * 300) + 30,
          Math.random() > 0.5 ? '正常工作量' : null,
        ]);
      }
    }

    console.log('Seed data inserted successfully!');
    console.log('Admin login: admin / admin123');
    console.log('User passwords: 123456');
  } catch (err) {
    console.error('Seed failed:', err);
  } finally {
    client.release();
    await pool.end();
  }
}

seed();
