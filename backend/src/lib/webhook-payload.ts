export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Извлекает токен из команды `/start <token>` (поддерживает `/start@bot <token>`). */
export function extractStartToken(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  const parts = text.trim().split(/\s+/);
  const command = parts[0] ?? '';
  if (!/^\/start(?:@[A-Za-z0-9_]+)?$/i.test(command)) return null;
  const token = parts[1]?.trim();
  if (!token || token.length > 64) return null;
  return token;
}

export interface BlockSenderPayload {
  recognized: boolean;
  messageLogId: string | null;
}

function parseBlockPayloadValue(value: unknown, depth = 0): BlockSenderPayload {
  if (depth > 2 || value === null || value === undefined) {
    return { recognized: false, messageLogId: null };
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('block_sender:')) {
      const id = trimmed.slice('block_sender:'.length).trim();
      return { recognized: true, messageLogId: id.length > 0 ? id : null };
    }
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return parseBlockPayloadValue(JSON.parse(trimmed), depth + 1);
      } catch {
        return { recognized: false, messageLogId: null };
      }
    }
    return { recognized: false, messageLogId: null };
  }

  if (isRecord(value)) {
    const command = value.command ?? value.action;
    if (command === 'block_sender') {
      const rawId = value.message_log_id ?? value.messageLogId ?? value.id;
      const id =
        typeof rawId === 'string' ? rawId.trim() : typeof rawId === 'number' ? String(rawId) : '';
      return { recognized: true, messageLogId: id.length > 0 ? id : null };
    }
  }

  return { recognized: false, messageLogId: null };
}

/** Разбирает payload inline-кнопки `block_sender:{message_log_id}` в строковом или JSON-виде. */
export function parseBlockSenderPayload(payload: unknown): BlockSenderPayload {
  return parseBlockPayloadValue(payload);
}
