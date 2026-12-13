import { createHash, randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../config/database.js';
import { requireRestaurant } from '../middleware/auth.js';
import { rateLimit } from '../middleware/security.js';
import { createBusinessSession, identityFromAccess, refreshBusinessSession } from '../services/auth.js';
import { createRestaurantBranch } from '../services/restaurant-demo.js';
import { branchesFor, inRestaurantTransaction, logRestaurantAction, type RestaurantDb } from '../services/restaurant-workspace.js';
import { assert } from '../utils/errors.js';

const email = z.string().trim().pipe(z.email().max(254)).transform(value => value.toLowerCase());
const password = z.string().min(8, 'Минимум 8 символов').refine(value => Buffer.byteLength(value, 'utf8') <= 72, 'Пароль слишком длинный');
const code = z.string().trim().regex(/^[A-Za-z0-9_-]{12,32}$/);
const registration = z.object({
  email, password, name: z.string().trim().min(2).max(80),
  restaurantName: z.string().trim().min(2).max(100).optional(), inviteCode: code.optional(),
}).strict().refine(value => Boolean(value.restaurantName) !== Boolean(value.inviteCode), 'Укажите ресторан или код приглашения');
const login = z.object({ email, password: z.string().min(1).refine(value => Buffer.byteLength(value, 'utf8') <= 72) }).strict();

const invitationHash = (value: string) => createHash('sha256').update(value).digest('hex');

export function restaurantInvitation() {
  const plain = randomBytes(12).toString('base64url');
  return {
    plain, invitationHash: invitationHash(plain), invitationExpiry: new Date(Date.now() + 7 * 86_400_000),
  };
}

export async function joinRestaurantTeam(tx: RestaurantDb, userId: string, invitation: string, actor: string) {
  const now = new Date();
  const member = await tx.restaurantTeamMember.findFirst({
    where: {
      invitationHash: invitationHash(invitation), invitationExpiry: { gt: now }, active: true,
      userId: null, restaurant: { workspaceEnabled: true },
    },
  });
  assert(member, 404, 'INVITE_INVALID', 'Код приглашения недействителен или уже использован');
  const result = await tx.restaurantTeamMember.updateMany({
    where: { id: member.id, invitationHash: member.invitationHash, active: true, userId: null, invitationExpiry: { gt: now } },
    data: { userId, invitationHash: null, invitationExpiry: null, isAvailable: true },
  });
  assert(result.count === 1, 409, 'INVITE_USED', 'Приглашение уже использовано');
  await logRestaurantAction(tx, member.restaurantId, actor, 'TEAM_JOINED', member.name);
  return member.restaurantId;
}

async function loginResponse(user: { id: string; name: string; username: string; email: string | null; tokenVersion: number }) {
  const branches = await branchesFor(user.id);
  assert(branches.length && user.email, 401, 'UNAUTHORIZED', 'У аккаунта нет доступа к кабинету ресторана');
  const first = branches[0]!;
  const session = await createBusinessSession(user);
  return {
    ...session,
    user: {
      id: user.id, email: user.email, name: user.name, username: user.username, role: 'RESTAURANT',
      restaurantId: first.id, restaurantName: first.name,
    },
    restaurants: branches.map(branch => ({ id: branch.id, name: branch.name, addressText: branch.addressText, logoUrl: '', slug: branch.id })),
  };
}

export const restaurantAuthRouter = Router();
restaurantAuthRouter.post('/register', rateLimit('restaurant-register', 15, 3600), async (req, res) => {
  const input = registration.parse(req.body);
  const passwordHash = await bcrypt.hash(input.password, 12);
  const user = await inRestaurantTransaction(async tx => {
    const account = await tx.user.create({
      data: {
        email: input.email, passwordHash, username: 'restaurant_' + randomUUID().replaceAll('-', ''), name: input.name, role: 'RESTAURANT',
        settings: { create: { language: 'ru', theme: 'light' } },
      },
    });
    if (input.inviteCode) await joinRestaurantTeam(tx, account.id, input.inviteCode, input.name);
    else await createRestaurantBranch(tx, account.id, { name: input.restaurantName! });
    return account;
  });
  res.status(201).json({ data: await loginResponse(user) });
});

restaurantAuthRouter.post('/login', rateLimit('restaurant-login', 30, 900), async (req, res) => {
  const input = login.parse(req.body);
  const user = await db.user.findUnique({ where: { email: input.email } });
  const dummy = '$2b$12$W5HK5wNwf86cby4uX7JS6evD8f54zyvWLVoDjxZdjAh60sFdn7A8S';
  const valid = await bcrypt.compare(input.password, user?.role === 'RESTAURANT' ? user.passwordHash : dummy);
  assert(user && user.role === 'RESTAURANT' && valid, 401, 'INVALID_CREDENTIALS', 'Проверьте почту и пароль');
  res.json({ data: await loginResponse(user) });
});

restaurantAuthRouter.post('/refresh', rateLimit('restaurant-refresh', 120, 900), async (req, res) => {
  const { refreshToken } = z.object({ refreshToken: z.string().min(1).max(2500) }).strict().parse(req.body);
  const tokens = await refreshBusinessSession(refreshToken);
  const identity = await identityFromAccess(tokens.accessToken);
  assert((await branchesFor(identity.id)).length, 401, 'UNAUTHORIZED', 'Доступ к кабинету отозван');
  res.json({ data: tokens });
});

restaurantAuthRouter.post('/logout', requireRestaurant, async (req, res) => {
  await db.session.deleteMany({ where: { id: req.user!.sessionId, userId: req.user!.id } });
  res.json({ data: { signedOut: true } });
});
