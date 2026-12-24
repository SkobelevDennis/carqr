import { closeDatabase, pool } from '../db/pool.js';

/**
 * T1.9 — автоматическая сверка фактической схемы БД со спецификацией
 * (backend_frontend_spec.md, раздел 1), включая поведенческие проверки
 * значений по умолчанию, триггера updated_at и действий ON DELETE.
 *
 * Использование:
 *   npm run db:verify
 *   npm run db:verify -- --verbose
 *
 * Скрипт ничего не изменяет в БД: поведенческие проверки выполняются
 * в транзакции с ROLLBACK.
 */

interface ColumnSpec {
  dataType: string;
  udtName: string;
  nullable: boolean;
  maxLength: number | null;
  defaultValue: string | null;
}

interface ColumnOptions {
  nullable?: boolean;
  maxLength?: number;
  defaultValue?: string;
}

function col(dataType: string, udtName: string, options: ColumnOptions = {}): ColumnSpec {
  return {
    dataType,
    udtName,
    nullable: options.nullable ?? false,
    maxLength: options.maxLength ?? null,
    defaultValue: options.defaultValue ?? null,
  };
}

const uuidPk = (): ColumnSpec => col('uuid', 'uuid', { defaultValue: 'uuid_generate_v4()' });
const timestamptzNow = (): ColumnSpec =>
  col('timestamp with time zone', 'timestamptz', { defaultValue: 'now()' });

const EXPECTED_TABLES: Record<string, Record<string, ColumnSpec>> = {
  users: {
    id: uuidPk(),
    email: col('character varying', 'varchar', { nullable: true, maxLength: 255 }),
    phone: col('character varying', 'varchar', { nullable: true, maxLength: 32 }),
    subscription_until: col('timestamp with time zone', 'timestamptz', { nullable: true }),
    created_at: timestamptzNow(),
    updated_at: timestamptzNow(),
    password_hash: col('character varying', 'varchar', { nullable: true, maxLength: 255 }),
  },
  qr_codes: {
    id: uuidPk(),
    slug: col('character varying', 'varchar', { maxLength: 16 }),
    user_id: col('uuid', 'uuid', { nullable: true }),
    status: col('USER-DEFINED', 'qr_status', { defaultValue: "'NEW'::qr_status" }),
    batch_id: col('character varying', 'varchar', { nullable: true, maxLength: 64 }),
    activated_at: col('timestamp with time zone', 'timestamptz', { nullable: true }),
    created_at: timestamptzNow(),
    photo_enabled: col('boolean', 'bool', { defaultValue: 'true' }),
  },
  messenger_bindings: {
    id: uuidPk(),
    user_id: col('uuid', 'uuid'),
    platform: col('USER-DEFINED', 'messenger_platform'),
    chat_id: col('character varying', 'varchar', { maxLength: 128 }),
    username: col('character varying', 'varchar', { nullable: true, maxLength: 128 }),
    is_primary: col('boolean', 'bool', { defaultValue: 'true' }),
    created_at: timestamptzNow(),
  },
  bot_link_tokens: {
    token: col('character varying', 'varchar', { maxLength: 64 }),
    user_id: col('uuid', 'uuid'),
    platform: col('USER-DEFINED', 'messenger_platform'),
    expires_at: col('timestamp with time zone', 'timestamptz'),
  },
  messages_log: {
    id: uuidPk(),
    qr_code_id: col('uuid', 'uuid'),
    sender_ip: col('inet', 'inet'),
    sender_fingerprint: col('character varying', 'varchar', { nullable: true, maxLength: 128 }),
    has_photo: col('boolean', 'bool', { defaultValue: 'false' }),
    is_blocked_sender: col('boolean', 'bool', { defaultValue: 'false' }),
    created_at: timestamptzNow(),
  },
  payments: {
    id: uuidPk(),
    user_id: col('uuid', 'uuid'),
    provider: col('character varying', 'varchar', { maxLength: 32 }),
    provider_payment_id: col('character varying', 'varchar', { maxLength: 128 }),
    status: col('character varying', 'varchar', { maxLength: 32 }),
    amount: col('numeric', 'numeric'),
    currency: col('character varying', 'varchar', { maxLength: 3 }),
    paid_at: col('timestamp with time zone', 'timestamptz', { nullable: true }),
    created_at: timestamptzNow(),
  },
};

const EXPECTED_ENUMS: Record<string, string[]> = {
  qr_status: ['NEW', 'ACTIVE', 'BLOCKED'],
  messenger_platform: ['TELEGRAM', 'VK', 'MAX', 'WHATSAPP'],
};

const EXPECTED_CONSTRAINTS: Record<string, string[]> = {
  users: ['PRIMARY KEY (id)', 'UNIQUE (email)', 'UNIQUE (phone)'],
  qr_codes: [
    'PRIMARY KEY (id)',
    'UNIQUE (slug)',
    'FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL',
  ],
  messenger_bindings: [
    'PRIMARY KEY (id)',
    'UNIQUE (user_id, platform)',
    'FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE',
  ],
  bot_link_tokens: [
    'PRIMARY KEY (token)',
    'FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE',
  ],
  messages_log: [
    'PRIMARY KEY (id)',
    'FOREIGN KEY (qr_code_id) REFERENCES qr_codes(id) ON DELETE CASCADE',
  ],
  payments: [
    'PRIMARY KEY (id)',
    'UNIQUE (provider, provider_payment_id)',
    'FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE',
  ],
};

const EXPECTED_INDEXES: Array<{ table: string; name: string; columns: string }> = [
  { table: 'qr_codes', name: 'idx_qr_codes_slug', columns: 'slug' },
  { table: 'qr_codes', name: 'idx_qr_codes_user_id', columns: 'user_id' },
  {
    table: 'messages_log',
    name: 'idx_messages_log_qr_ip',
    columns: 'qr_code_id, sender_ip, created_at',
  },
  { table: 'payments', name: 'idx_payments_user_id', columns: 'user_id' },
];

const UPDATED_AT_TRIGGER = 'users_set_updated_at';
const TEST_EMAIL = 'schema-verify@example.test';
const TEST_SLUG = 'verify01';

function quoteList(values: string[]): string {
  return values.map((value) => `"${value}"`).join(', ');
}

async function main(): Promise<number> {
  const verbose = process.argv.includes('--verbose');
  const failures: string[] = [];
  let passed = 0;

  const check = (ok: boolean, description: string, details?: string): void => {
    if (ok) {
      passed += 1;
      if (verbose) console.log(`  ✓ ${description}`);
      return;
    }
    failures.push(details ? `${description} — ${details}` : description);
  };

  const tableNames = Object.keys(EXPECTED_TABLES);

  // --- Расширение uuid-ossp ---
  const extension = await pool.query<{ installed: boolean }>(
    "SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'uuid-ossp') AS installed",
  );
  check(extension.rows[0]?.installed === true, 'Расширение uuid-ossp установлено');

  // --- ENUM-типы ---
  const enums = await pool.query<{ name: string; labels: string[] }>(
    `SELECT t.typname AS name, array_agg(e.enumlabel::text ORDER BY e.enumsortorder) AS labels
     FROM pg_type t
     JOIN pg_enum e ON e.enumtypid = t.oid
     JOIN pg_namespace n ON n.oid = t.typnamespace
     WHERE n.nspname = 'public' AND t.typname = ANY($1::text[])
     GROUP BY t.typname`,
    [Object.keys(EXPECTED_ENUMS)],
  );
  for (const [name, expectedLabels] of Object.entries(EXPECTED_ENUMS)) {
    const actual = enums.rows.find((row) => row.name === name);
    const actualLabels = actual?.labels ?? [];
    check(
      JSON.stringify(actualLabels) === JSON.stringify(expectedLabels),
      `ENUM ${name}: значения и порядок`,
      `получено [${actualLabels.join(', ')}], ожидалось [${expectedLabels.join(', ')}]`,
    );
  }

  // --- Колонки таблиц ---
  const columns = await pool.query<{
    table_name: string;
    column_name: string;
    data_type: string;
    udt_name: string;
    is_nullable: 'YES' | 'NO';
    character_maximum_length: number | null;
    column_default: string | null;
  }>(
    `SELECT table_name, column_name, data_type, udt_name, is_nullable,
            character_maximum_length, column_default
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = ANY($1::text[])
     ORDER BY table_name, ordinal_position`,
    [tableNames],
  );

  for (const table of tableNames) {
    const expectedColumns = EXPECTED_TABLES[table] ?? {};
    const expectedNames = Object.keys(expectedColumns);
    const actualRows = columns.rows.filter((row) => row.table_name === table);
    const actualNames = actualRows.map((row) => row.column_name);

    const missing = expectedNames.filter((name) => !actualNames.includes(name));
    const extra = actualNames.filter((name) => !(name in expectedColumns));
    check(
      missing.length === 0 && extra.length === 0,
      `Таблица ${table}: состав колонок`,
      `отсутствуют: [${missing.join(', ')}], лишние: [${extra.join(', ')}]`,
    );

    for (const name of expectedNames) {
      const spec = expectedColumns[name];
      const actual = actualRows.find((row) => row.column_name === name);
      if (!spec || !actual) continue;

      const problems: string[] = [];
      const actualNullable = actual.is_nullable === 'YES';
      if (actual.data_type !== spec.dataType) {
        problems.push(`тип ${actual.data_type}, ожидался ${spec.dataType}`);
      }
      if (actual.udt_name !== spec.udtName) {
        problems.push(`udt ${actual.udt_name}, ожидался ${spec.udtName}`);
      }
      if (actualNullable !== spec.nullable) {
        problems.push(`nullable=${actualNullable}, ожидалось ${spec.nullable}`);
      }
      if (actual.character_maximum_length !== spec.maxLength) {
        problems.push(`длина ${actual.character_maximum_length}, ожидалось ${spec.maxLength}`);
      }
      if (actual.column_default !== spec.defaultValue) {
        problems.push(
          `default ${actual.column_default ?? 'NULL'}, ожидалось ${spec.defaultValue ?? 'NULL'}`,
        );
      }

      check(problems.length === 0, `Колонка ${table}.${name}`, problems.join('; '));
    }
  }

  // --- Ограничения (PK / UNIQUE / FK с ON DELETE) ---
  const constraints = await pool.query<{ table_name: string; definition: string }>(
    `SELECT c.relname AS table_name, pg_get_constraintdef(con.oid) AS definition
     FROM pg_constraint con
     JOIN pg_class c ON c.oid = con.conrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND con.contype IN ('p', 'u', 'f') AND c.relname = ANY($1::text[])`,
    [tableNames],
  );

  for (const [table, expectedDefs] of Object.entries(EXPECTED_CONSTRAINTS)) {
    const actualDefs = constraints.rows
      .filter((row) => row.table_name === table)
      .map((row) => row.definition);
    const missing = expectedDefs.filter((def) => !actualDefs.includes(def));
    const extra = actualDefs.filter((def) => !expectedDefs.includes(def));
    check(
      missing.length === 0 && extra.length === 0,
      `Таблица ${table}: ограничения (PK / UNIQUE / FK)`,
      `отсутствуют: [${missing.join(' | ')}], лишние: [${extra.join(' | ')}]`,
    );
  }

  // --- Индексы ---
  const indexes = await pool.query<{ tablename: string; indexname: string; indexdef: string }>(
    `SELECT tablename, indexname, indexdef
     FROM pg_indexes
     WHERE schemaname = 'public' AND tablename = ANY($1::text[])`,
    [tableNames],
  );

  for (const expected of EXPECTED_INDEXES) {
    const actual = indexes.rows.find(
      (row) => row.tablename === expected.table && row.indexname === expected.name,
    );
    const expectedDef = `CREATE INDEX ${expected.name} ON public.${expected.table} USING btree (${expected.columns})`;
    check(
      actual !== undefined && actual.indexdef === expectedDef,
      `Индекс ${expected.name} на ${expected.table} (${expected.columns})`,
      actual ? `получено: ${actual.indexdef}` : 'индекс не найден',
    );
  }

  // --- Триггер users.updated_at ---
  const trigger = await pool.query<{ tgname: string }>(
    `SELECT t.tgname
     FROM pg_trigger t
     JOIN pg_class c ON c.oid = t.tgrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relname = 'users' AND NOT t.tgisinternal`,
  );
  check(
    trigger.rows.some((row) => row.tgname === UPDATED_AT_TRIGGER),
    `Триггер ${UPDATED_AT_TRIGGER} на users`,
    trigger.rows.length > 0
      ? `найдены: ${quoteList(trigger.rows.map((row) => row.tgname))}`
      : 'не найден',
  );

  // --- Поведенческие проверки в транзакции с ROLLBACK ---
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const userRes = await client.query<{ id: string; created_at: Date; updated_at: Date }>(
      'INSERT INTO users (email) VALUES ($1) RETURNING id, created_at, updated_at',
      [TEST_EMAIL],
    );
    const user = userRes.rows[0];
    if (!user) throw new Error('INSERT INTO users не вернул строку');
    check(
      Boolean(user.id) && user.created_at instanceof Date && user.updated_at instanceof Date,
      'users: DEFAULT для id, created_at, updated_at работают',
    );

    // Триггер updated_at
    await client.query('SELECT pg_sleep(0.02)');
    const updatedRes = await client.query<{ updated_at: Date }>(
      'UPDATE users SET phone = $2 WHERE id = $1 RETURNING updated_at',
      [user.id, '+70000000000'],
    );
    const newUpdatedAt = updatedRes.rows[0]?.updated_at;
    check(
      newUpdatedAt !== undefined && newUpdatedAt.getTime() > user.updated_at.getTime(),
      'Триггер users_set_updated_at обновляет updated_at при UPDATE',
      `было ${user.updated_at.toISOString()}, стало ${newUpdatedAt?.toISOString()}`,
    );

    // DEFAULT для qr_codes.status и qr_codes.photo_enabled
    const qrRes = await client.query<{
      id: string;
      status: string;
      user_id: string;
      photo_enabled: boolean;
    }>(
      'INSERT INTO qr_codes (slug, user_id) VALUES ($1, $2) RETURNING id, status, user_id, photo_enabled',
      [TEST_SLUG, user.id],
    );
    const qr = qrRes.rows[0];
    if (!qr) throw new Error('INSERT INTO qr_codes не вернул строку');
    check(qr.status === 'NEW', 'qr_codes.status по умолчанию = NEW', `получено: ${qr.status}`);
    check(
      qr.photo_enabled === true,
      'qr_codes.photo_enabled по умолчанию = TRUE',
      `получено: ${qr.photo_enabled}`,
    );
    check(qr.user_id === user.id, 'qr_codes.user_id сохраняет ссылку на users');

    // DEFAULT is_primary и UNIQUE(user_id, platform)
    const bindingRes = await client.query<{ id: string; is_primary: boolean }>(
      `INSERT INTO messenger_bindings (user_id, platform, chat_id)
       VALUES ($1, 'TELEGRAM', 'chat-verify-1')
       RETURNING id, is_primary`,
      [user.id],
    );
    const binding = bindingRes.rows[0];
    check(binding?.is_primary === true, 'messenger_bindings.is_primary по умолчанию = TRUE');

    let duplicateRejected = false;
    try {
      await client.query('SAVEPOINT dup_binding');
      await client.query(
        `INSERT INTO messenger_bindings (user_id, platform, chat_id)
         VALUES ($1, 'TELEGRAM', 'chat-verify-2')`,
        [user.id],
      );
      await client.query('RELEASE SAVEPOINT dup_binding');
    } catch {
      duplicateRejected = true;
      await client.query('ROLLBACK TO SAVEPOINT dup_binding');
    }
    check(duplicateRejected, 'messenger_bindings: UNIQUE(user_id, platform) не даёт создать дубль');

    // bot_link_tokens
    await client.query(
      `INSERT INTO bot_link_tokens (token, user_id, platform, expires_at)
       VALUES ('lnk_verify01', $1, 'TELEGRAM', NOW() + INTERVAL '10 minutes')`,
      [user.id],
    );

    // DEFAULT messages_log
    const msgRes = await client.query<{
      id: string;
      has_photo: boolean;
      is_blocked_sender: boolean;
    }>(
      `INSERT INTO messages_log (qr_code_id, sender_ip)
       VALUES ($1, '203.0.113.10')
       RETURNING id, has_photo, is_blocked_sender`,
      [qr.id],
    );
    const msg = msgRes.rows[0];
    check(
      msg !== undefined && msg.has_photo === false && msg.is_blocked_sender === false,
      'messages_log: has_photo и is_blocked_sender по умолчанию = FALSE',
    );

    // ON DELETE CASCADE: users -> messenger_bindings, bot_link_tokens
    await client.query('DELETE FROM users WHERE id = $1', [user.id]);

    const qrAfterUserDelete = await client.query<{ user_id: string | null }>(
      'SELECT user_id FROM qr_codes WHERE id = $1',
      [qr.id],
    );
    check(
      qrAfterUserDelete.rows[0]?.user_id === null,
      'qr_codes.user_id: ON DELETE SET NULL при удалении пользователя',
    );

    const bindingsLeft = await client.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM messenger_bindings WHERE user_id = $1',
      [user.id],
    );
    check(
      bindingsLeft.rows[0]?.count === '0',
      'messenger_bindings: ON DELETE CASCADE при удалении пользователя',
    );

    const tokensLeft = await client.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM bot_link_tokens WHERE user_id = $1',
      [user.id],
    );
    check(
      tokensLeft.rows[0]?.count === '0',
      'bot_link_tokens: ON DELETE CASCADE при удалении пользователя',
    );

    // Сообщение ещё привязано к qr_codes (qr-код не удалён)
    const msgBeforeQrDelete = await client.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM messages_log WHERE id = $1',
      [msg?.id ?? '00000000-0000-0000-0000-000000000000'],
    );
    check(
      msgBeforeQrDelete.rows[0]?.count === '1',
      'messages_log сохраняется после удаления пользователя (пока существует qr_code)',
    );

    // ON DELETE CASCADE: qr_codes -> messages_log
    await client.query('DELETE FROM qr_codes WHERE id = $1', [qr.id]);
    const msgsLeft = await client.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM messages_log WHERE qr_code_id = $1',
      [qr.id],
    );
    check(msgsLeft.rows[0]?.count === '0', 'messages_log: ON DELETE CASCADE при удалении QR-кода');
  } catch (err) {
    check(
      false,
      'Поведенческие проверки (транзакция с ROLLBACK)',
      err instanceof Error ? err.message : String(err),
    );
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    client.release();
  }

  console.log(
    `[db:verify] Проверок пройдено: ${passed}, ошибок: ${failures.length}.` +
      (failures.length === 0 ? ' Схема соответствует спецификации.' : ''),
  );
  if (failures.length > 0) {
    for (const failure of failures) console.error(`  ✗ ${failure}`);
    console.error('[db:verify] Обнаружены расхождения схемы со спецификацией.');
  }

  return failures.length;
}

try {
  const failureCount = await main();
  if (failureCount > 0) process.exitCode = 1;
} catch (err) {
  console.error('[db:verify] Ошибка выполнения:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
