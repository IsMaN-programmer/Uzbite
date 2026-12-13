import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { db } from '../config/database.js';
import { requireAuth } from '../middleware/auth.js';
import { rateLimit } from '../middleware/security.js';
import { readReceipt, storeUpload } from '../services/storage.js';
import { cardTransferAvailable, restaurantAcceptsCheckout } from '../services/orders.js';
import { assert } from '../utils/errors.js';

const multipart = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 0 } });
export const uploadRouter = Router();
uploadRouter.use(requireAuth);
uploadRouter.post('/avatar', rateLimit('upload', 30, 3600), multipart.single('file'), async (req, res) => { res.status(201).json({ data: await storeUpload(req.user!.id, 'AVATAR', req.file) }); });
uploadRouter.post('/receipt', rateLimit('upload', 30, 3600), multipart.single('file'), async (req, res) => {
  const restaurantId = z.string().trim().min(1).max(100).optional().parse(req.query.restaurantId);
  let managedBranchId: string | undefined;
  if (restaurantId) {
    const restaurant = await db.restaurant.findUnique({ where: { id: restaurantId } });
    assert(restaurant && restaurantAcceptsCheckout(restaurant) && cardTransferAvailable(restaurant), 409, 'CARD_UNAVAILABLE', 'Перевод для этого ресторана недоступен');
    if (restaurant.workspaceEnabled) managedBranchId = restaurant.id;
  }
  res.status(201).json({ data: await storeUpload(req.user!.id, 'RECEIPT', req.file, managedBranchId) });
});
uploadRouter.get('/:id', async (req, res) => {
  const receipt = await readReceipt(req.user!.id, req.params.id as string);
  res.setHeader('Cache-Control', 'private, no-store');
  if ('url' in receipt && receipt.url) res.redirect(receipt.url);
  else res.type(receipt.mimeType!).send(receipt.content);
});
