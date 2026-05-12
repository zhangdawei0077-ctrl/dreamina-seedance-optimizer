import { Injectable, Inject, BadRequestException } from '@nestjs/common';
import { Pool } from 'pg';

const PLATFORM_CREDIT_TYPE_KEYS = {
  dreamina: 'credit_type_dreamina',
  libtv: 'credit_type_libtv',
  lovart: 'credit_type_lovart',
};
const VALID_CREDIT_TYPES = new Set(['video', 'image']);

@Injectable()
export class SettingsService {
  constructor(@Inject('PG_POOL') private pool: Pool) {}

  async getAll() {
    const result = await this.pool.query('SELECT key, value FROM app_settings');
    const settings: Record<string, string> = {};
    result.rows.forEach(r => { settings[r.key] = r.value; });
    return { ok: true, settings };
  }

  async getPluginConfig() {
    const result = await this.pool.query('SELECT key, value FROM app_settings');
    const config: Record<string, string> = {};
    result.rows.forEach(r => { config[r.key] = r.value; });
    return { ok: true, config };
  }

  async update(key: string, value: string) {
    if (!key || value === undefined) throw new BadRequestException('key and value are required');

    const allowedKeys = [
      'detection_interval',
      PLATFORM_CREDIT_TYPE_KEYS.dreamina,
      PLATFORM_CREDIT_TYPE_KEYS.libtv,
      PLATFORM_CREDIT_TYPE_KEYS.lovart,
    ];
    if (!allowedKeys.includes(key)) throw new BadRequestException('invalid settings key');

    let normalizedValue: string;
    if (key === 'detection_interval') {
      const numVal = parseInt(value, 10);
      if (isNaN(numVal) || numVal < 1 || numVal > 1440) throw new BadRequestException('detection_interval must be between 1 and 1440 minutes');
      normalizedValue = String(numVal);
    } else {
      const typeValue = String(value).toLowerCase();
      if (!VALID_CREDIT_TYPES.has(typeValue)) throw new BadRequestException('credit_type must be video or image');
      normalizedValue = typeValue;
    }

    await this.pool.query(
      `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()`,
      [key, normalizedValue],
    );
    return { ok: true, key, value: normalizedValue };
  }

  async reclassifyHistory(mappings: Record<string, string>) {
    const settingsMap = await this.getPlatformCreditTypeMap();
    const mergedMap = {
      dreamina: String(mappings.dreamina || (settingsMap as any).dreamina).toLowerCase(),
      libtv: String(mappings.libtv || (settingsMap as any).libtv).toLowerCase(),
      lovart: String(mappings.lovart || (settingsMap as any).lovart).toLowerCase(),
    };

    for (const val of Object.values(mergedMap)) {
      if (!VALID_CREDIT_TYPES.has(val)) throw new BadRequestException('mappings values must be video or image');
    }

    const updates: any[] = [];
    for (const [platformKey, creditTypeValue] of Object.entries(mergedMap)) {
      const updateResult = await this.pool.query(
        `UPDATE credits_history SET credit_type = $1 WHERE platform = $2 AND COALESCE(credit_type, '') <> $1`,
        [creditTypeValue, platformKey],
      );
      updates.push({ platform: platformKey, creditType: creditTypeValue, updatedRows: updateResult.rowCount || 0 });
    }

    return { ok: true, updates };
  }

  private async getPlatformCreditTypeMap() {
    const keys = Object.values(PLATFORM_CREDIT_TYPE_KEYS);
    const result = await this.pool.query('SELECT key, value FROM app_settings WHERE key = ANY($1::text[])', [keys]);
    const map: Record<string, string> = { dreamina: 'video', libtv: 'video', lovart: 'video' };
    for (const row of result.rows) {
      const val = String(row.value || '').toLowerCase();
      if (!VALID_CREDIT_TYPES.has(val)) continue;
      if (row.key === PLATFORM_CREDIT_TYPE_KEYS.dreamina) map.dreamina = val;
      if (row.key === PLATFORM_CREDIT_TYPE_KEYS.libtv) map.libtv = val;
      if (row.key === PLATFORM_CREDIT_TYPE_KEYS.lovart) map.lovart = val;
    }
    return map;
  }
}
