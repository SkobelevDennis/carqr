import { Router } from 'express';
import { HttpError } from '../lib/http-error.js';
import { serializeUser } from '../lib/presenters.js';
import { authRequired, getAuthUserId } from '../middleware/auth.js';
import { loginSchema, registerSchema } from '../schemas/auth.schema.js';
import { formatValidationIssues } from '../schemas/validation.js';
import { getCurrentUser, loginUser, registerUser } from '../services/auth.service.js';

export const authRouter: Router = Router();

/** T3.1: регистрация (email и/или телефон + пароль). */
authRouter.post('/auth/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, 'VALIDATION_ERROR', formatValidationIssues(parsed.error));
  }

  const result = await registerUser(parsed.data);
  res.status(201).json({ token: result.token, user: serializeUser(result.user) });
});

/** T3.1: вход по identifier (email или телефон) и паролю. */
authRouter.post('/auth/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, 'VALIDATION_ERROR', formatValidationIssues(parsed.error));
  }

  const result = await loginUser(parsed.data);
  res.json({ token: result.token, user: serializeUser(result.user) });
});

/** T3.1: профиль текущего пользователя по JWT. */
authRouter.get('/auth/me', authRequired, async (_req, res) => {
  const user = await getCurrentUser(getAuthUserId(res));
  res.json({ user: serializeUser(user) });
});
