import { pool } from '../db/pool.js';

export interface UserPublic {
  id: string;
  email: string | null;
  phone: string | null;
  subscriptionUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserWithPassword extends UserPublic {
  passwordHash: string | null;
}

export interface CreateUserInput {
  email: string | null;
  phone: string | null;
  passwordHash: string;
}

interface UserPublicRow {
  id: string;
  email: string | null;
  phone: string | null;
  subscription_until: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface UserWithPasswordRow extends UserPublicRow {
  password_hash: string | null;
}

const PUBLIC_COLUMNS = 'id, email, phone, subscription_until, created_at, updated_at';

function mapPublic(row: UserPublicRow): UserPublic {
  return {
    id: row.id,
    email: row.email,
    phone: row.phone,
    subscriptionUntil: row.subscription_until,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapWithPassword(row: UserWithPasswordRow): UserWithPassword {
  return { ...mapPublic(row), passwordHash: row.password_hash };
}

export async function findUserByEmail(email: string): Promise<UserWithPassword | null> {
  const { rows } = await pool.query<UserWithPasswordRow>(
    `SELECT ${PUBLIC_COLUMNS}, password_hash FROM users WHERE email = $1`,
    [email],
  );
  const row = rows[0];
  return row ? mapWithPassword(row) : null;
}

export async function findUserByPhone(phone: string): Promise<UserWithPassword | null> {
  const { rows } = await pool.query<UserWithPasswordRow>(
    `SELECT ${PUBLIC_COLUMNS}, password_hash FROM users WHERE phone = $1`,
    [phone],
  );
  const row = rows[0];
  return row ? mapWithPassword(row) : null;
}

export async function findUserById(id: string): Promise<UserPublic | null> {
  const { rows } = await pool.query<UserPublicRow>(
    `SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`,
    [id],
  );
  const row = rows[0];
  return row ? mapPublic(row) : null;
}

export async function createUser(input: CreateUserInput): Promise<UserPublic> {
  const { rows } = await pool.query<UserPublicRow>(
    `INSERT INTO users (email, phone, password_hash)
     VALUES ($1, $2, $3)
     RETURNING ${PUBLIC_COLUMNS}`,
    [input.email, input.phone, input.passwordHash],
  );
  const row = rows[0];
  if (!row) throw new Error('INSERT INTO users не вернул строку');
  return mapPublic(row);
}
