import { Injectable, Inject, BadRequestException } from '@nestjs/common';
import { Pool } from 'pg';

const DREAMINA_DOM_ONLY = "AND (platform <> 'dreamina' OR COALESCE(LOWER(source), '') = 'dom')";
const DREAMINA_DOM_ONLY_CH = "AND (ch.platform <> 'dreamina' OR COALESCE(LOWER(ch.source), '') = 'dom')";

function isClose(a: number, b: number, delta: number) {
  return Math.abs(a - b) <= delta;
}

const PLATFORM_CREDIT_TYPE_KEYS = {
  dreamina: 'credit_type_dreamina',
  libtv: 'credit_type_libtv',
  lovart: 'credit_type_lovart',
};
const VALID_CREDIT_TYPES = new Set(['video', 'image']);

@Injectable()
export class CreditsService {
  constructor(@Inject('PG_POOL') private pool: Pool) {}

  private async getPlatformCreditType(platform: string, fallbackType = 'video'): Promise<string> {
    const platformKey = String(platform || 'dreamina').toLowerCase();
    const settingsKey = PLATFORM_CREDIT_TYPE_KEYS[platformKey];
    if (!settingsKey) return fallbackType;

    const result = await this.pool.query('SELECT value FROM app_settings WHERE key = $1 LIMIT 1', [settingsKey]);
    const dbType = String(result.rows?.[0]?.value || '').toLowerCase();
    return VALID_CREDIT_TYPES.has(dbType) ? dbType : fallbackType;
  }

  async report(userId: number, credits: number, source?: string, dreaminaAccount?: string, dreaminaAccountName?: string, creditType?: string, platform?: string) {
    const platformKey = platform || 'dreamina';
    const accountKey = dreaminaAccount || null;
    const scopeAccountKey = accountKey || '';
    const ANOMALY_THRESHOLD = Number.parseInt(process.env.CREDITS_ANOMALY_THRESHOLD || '5000', 10);
    const ANOMALY_CONFIRM_DELTA = Number.parseInt(process.env.CREDITS_ANOMALY_CONFIRM_DELTA || '500', 10);

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      let isTransfer = false;
      if (accountKey) {
        const prevUsers = await client.query(
          `SELECT DISTINCT user_id FROM credits_history WHERE dreamina_account = $1 AND platform = $3 AND user_id != $2 LIMIT 1`,
          [accountKey, userId, platformKey],
        );
        isTransfer = prevUsers.rows.length > 0;
      }

      const result = await client.query(
        `INSERT INTO credits_history (user_id, credits, change_amount, source, dreamina_account, dreamina_account_name, is_transfer, credit_type, platform, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, timezone('Asia/Shanghai', NOW()))
         RETURNING id, credits, change_amount, source, dreamina_account, dreamina_account_name, is_transfer, created_at`,
        [userId, credits, 0, source || 'api', accountKey, dreaminaAccountName || null, isTransfer, creditType || 'other', platformKey],
      );
      const record = result.rows[0];

      const prev = await client.query(
        `SELECT credits FROM credits_history
         WHERE user_id = $1 AND id < $2 AND platform = $3 AND COALESCE(dreamina_account, '') = COALESCE($4, '')
         ORDER BY created_at DESC, id DESC LIMIT 1`,
        [userId, record.id, platformKey, accountKey],
      );

      const pendingResult = await client.query(
        `SELECT id, pending_record_id, base_credits, pending_credits, pending_change
         FROM credits_anomaly_pending WHERE user_id = $1 AND platform = $2 AND account_key = $3 FOR UPDATE`,
        [userId, platformKey, scopeAccountKey],
      );
      const pending = pendingResult.rows[0] || null;

      if (!prev.rows.length) {
        if (pending) {
          await client.query(`DELETE FROM credits_anomaly_pending WHERE id = $1`, [pending.id]);
        }
        await client.query('COMMIT');
        return { ok: true, record };
      }

      const prevCredits = prev.rows[0].credits;
      const immediateChange = credits - prevCredits;
      const threshold = Number.isFinite(ANOMALY_THRESHOLD) ? ANOMALY_THRESHOLD : 5000;
      const confirmDelta = Number.isFinite(ANOMALY_CONFIRM_DELTA) ? ANOMALY_CONFIRM_DELTA : 500;

      if (pending) {
        const changeFromBase = credits - pending.base_credits;
        const confirmPending = isClose(changeFromBase, pending.pending_change, confirmDelta);

        if (confirmPending) {
          const currentDelta = credits - pending.pending_credits;
          await client.query(`UPDATE credits_history SET change_amount = $1 WHERE id = $2`, [pending.pending_change, pending.pending_record_id]);
          await client.query(`UPDATE credits_history SET change_amount = $1 WHERE id = $2`, [currentDelta, record.id]);
          await client.query(`DELETE FROM credits_anomaly_pending WHERE id = $1`, [pending.id]);
          record.change_amount = currentDelta;
          await client.query('COMMIT');
          return { ok: true, record };
        }

        await client.query(`DELETE FROM credits_anomaly_pending WHERE id = $1`, [pending.id]);
        await client.query(`UPDATE credits_history SET change_amount = 0 WHERE id = $1`, [record.id]);
        record.change_amount = 0;
        await client.query('COMMIT');
        return { ok: true, record };
      }

      if (Math.abs(immediateChange) > threshold) {
        await client.query(`UPDATE credits_history SET change_amount = 0 WHERE id = $1`, [record.id]);
        await client.query(
          `INSERT INTO credits_anomaly_pending (user_id, platform, account_key, pending_record_id, base_credits, pending_credits, pending_change, threshold, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, timezone('Asia/Shanghai', NOW()), timezone('Asia/Shanghai', NOW()))
           ON CONFLICT (user_id, platform, account_key) DO UPDATE SET
             pending_record_id = EXCLUDED.pending_record_id, base_credits = EXCLUDED.base_credits,
             pending_credits = EXCLUDED.pending_credits, pending_change = EXCLUDED.pending_change,
             threshold = EXCLUDED.threshold, updated_at = timezone('Asia/Shanghai', NOW())`,
          [userId, platformKey, scopeAccountKey, record.id, prevCredits, credits, immediateChange, threshold],
        );
        record.change_amount = 0;
        await client.query('COMMIT');
        return { ok: true, record };
      }

      await client.query(`UPDATE credits_history SET change_amount = $1 WHERE id = $2`, [immediateChange, record.id]);
      record.change_amount = immediateChange;
      await client.query('COMMIT');
      return { ok: true, record };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getLatest(userId: number) {
    const result = await this.pool.query(
      `SELECT credits, created_at FROM credits_history WHERE user_id = $1 ${DREAMINA_DOM_ONLY} ORDER BY created_at DESC LIMIT 1`,
      [userId],
    );
    return { ok: true, record: result.rows[0] || null };
  }

  async getHistory(userId: number, limit?: number, offset?: number) {
    const rows = await this.pool.query(
      `SELECT id, credits, change_amount, source, created_at FROM credits_history WHERE user_id = $1 ${DREAMINA_DOM_ONLY} ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [userId, limit || 100, offset || 0],
    );
    return { ok: true, history: rows.rows };
  }

  async getPlatformCredits(userId: number) {
    const result = await this.pool.query(
      `SELECT DISTINCT ON (platform) platform, credits FROM credits_history WHERE user_id = $1 ${DREAMINA_DOM_ONLY} ORDER BY platform, created_at DESC`,
      [userId],
    );
    const map: Record<string, number | null> = { dreamina: null, libtv: null, lovart: null };
    result.rows.forEach(r => {
      if (r.platform && map.hasOwnProperty(r.platform)) map[r.platform] = r.credits;
    });
    return { ok: true, credits: map };
  }

  async getAllHistory(limit?: number, offset?: number) {
    const rows = await this.pool.query(
      `SELECT ch.id, ch.credits, ch.change_amount, ch.source, ch.created_at,
              u.username, u.real_name, ch.dreamina_account, ch.dreamina_account_name, ch.is_transfer
       FROM credits_history ch LEFT JOIN users u ON u.id = ch.user_id
       WHERE 1=1 ${DREAMINA_DOM_ONLY_CH}
       ORDER BY ch.created_at DESC LIMIT $1 OFFSET $2`,
      [limit || 200, offset || 0],
    );
    return { ok: true, history: rows.rows };
  }

  async getSummary() {
    const result = await this.pool.query(`
      SELECT u.id AS user_id, u.username, u.real_name,
        (SELECT credits FROM credits_history WHERE user_id = u.id ${DREAMINA_DOM_ONLY} ORDER BY created_at DESC LIMIT 1) AS current_credits,
        (SELECT dreamina_account FROM credits_history WHERE user_id = u.id AND dreamina_account IS NOT NULL ${DREAMINA_DOM_ONLY} ORDER BY created_at DESC LIMIT 1) AS dreamina_account,
        (SELECT dreamina_account_name FROM credits_history WHERE user_id = u.id AND dreamina_account_name IS NOT NULL ${DREAMINA_DOM_ONLY} ORDER BY created_at DESC LIMIT 1) AS dreamina_account_name,
        (SELECT created_at FROM credits_history WHERE user_id = u.id ${DREAMINA_DOM_ONLY} ORDER BY created_at DESC LIMIT 1) AS last_check,
        COUNT(ch.id) AS check_count,
        (SELECT SUM(ABS(change_amount)) FROM credits_history WHERE user_id = u.id AND change_amount != 0 ${DREAMINA_DOM_ONLY}) AS total_change
      FROM users u LEFT JOIN credits_history ch ON ch.user_id = u.id ${DREAMINA_DOM_ONLY_CH}
      GROUP BY u.id, u.username ORDER BY current_credits DESC NULLS LAST
    `);
    return { ok: true, summary: result.rows };
  }

  async getSummaryByAccount() {
    const result = await this.pool.query(`
      SELECT t.dreamina_account, t.dreamina_account_name,
        (SELECT credits FROM credits_history WHERE dreamina_account = t.dreamina_account ${DREAMINA_DOM_ONLY} ORDER BY created_at DESC LIMIT 1) AS current_credits,
        (SELECT created_at FROM credits_history WHERE dreamina_account = t.dreamina_account ${DREAMINA_DOM_ONLY} ORDER BY created_at DESC LIMIT 1) AS last_check,
        COUNT(*) AS check_count, COUNT(DISTINCT ch.user_id) AS user_count,
        (SELECT SUM(ABS(change_amount)) FROM credits_history WHERE dreamina_account = t.dreamina_account AND change_amount != 0 ${DREAMINA_DOM_ONLY}) AS total_change
      FROM (SELECT DISTINCT dreamina_account, dreamina_account_name FROM credits_history WHERE dreamina_account IS NOT NULL) t
      LEFT JOIN credits_history ch ON ch.dreamina_account = t.dreamina_account ${DREAMINA_DOM_ONLY_CH}
      GROUP BY t.dreamina_account, t.dreamina_account_name ORDER BY current_credits DESC NULLS LAST
    `);
    return { ok: true, accounts: result.rows };
  }

  async getAccountHistory(account: string) {
    const result = await this.pool.query(
      `SELECT ch.id, ch.credits, ch.change_amount, ch.source, ch.created_at, ch.is_transfer,
              u.username, u.real_name, ch.user_id, ch.dreamina_account, ch.dreamina_account_name
       FROM credits_history ch LEFT JOIN users u ON u.id = ch.user_id
       WHERE ch.dreamina_account = $1 ${DREAMINA_DOM_ONLY_CH}
       ORDER BY ch.created_at DESC`,
      [account],
    );
    return { ok: true, history: result.rows };
  }
}
