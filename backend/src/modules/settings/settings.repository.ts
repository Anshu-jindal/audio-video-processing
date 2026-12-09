import type { Database } from '../../db/database.js';
import { nowIso } from '../../shared/utils/time.js';

export interface AppSettings {
  signupEnabled: boolean;
}

/** Key/value runtime settings that administrators can change without a redeploy. */
export class SettingsRepository {
  constructor(private readonly db: Database) {}

  get(): AppSettings {
    const rows = this.db
      .prepare<[], { key: string; value: string }>('SELECT key, value FROM app_settings')
      .all();
    const values = new Map(rows.map((row) => [row.key, row.value]));

    return {
      signupEnabled: values.get('signup_enabled') !== 'false',
    };
  }

  update(patch: Partial<AppSettings>): AppSettings {
    const upsert = this.db.prepare(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    );

    if (patch.signupEnabled !== undefined) {
      upsert.run('signup_enabled', String(patch.signupEnabled), nowIso());
    }

    return this.get();
  }
}
