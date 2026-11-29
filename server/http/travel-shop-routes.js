import { z } from 'zod';
import { mutation } from './mutations.js';
import { tripSchema, productSchema, passwordSchema, newPasswordSchema } from './schemas.js';

export function installTravelShopRoutes(app, services) {
  mutation(app, services, 'submitTrip', '/api/trips', tripSchema);
  mutation(app, services, 'checkin', '/api/checkin', z.object({}));
  mutation(
    app,
    services,
    'claimAttendance',
    '/api/rewards',
    z.object({ kind: z.enum(['weekly', 'monthly']) }),
  );
  mutation(
    app,
    services,
    'redeem',
    '/api/orders',
    z.object({
      productId: z.number().int().positive(),
      quantity: z.number().int().min(1).max(20),
      version: z.number().int().positive(),
    }),
  );
  mutation(app, services, 'cancelOrder', '/api/orders/:id/cancel', z.object({}));
  mutation(
    app,
    services,
    'publishPost',
    '/api/posts',
    z.object({ content: z.string().trim().min(1).max(500) }),
  );
  mutation(app, services, 'deletePost', '/api/posts/:id/delete', z.object({}));
  mutation(app, services, 'likePost', '/api/posts/:id/like', z.object({ liked: z.boolean() }));
  mutation(
    app,
    services,
    'updateProfile',
    '/api/profile',
    z.object({
      name: z.string().trim().min(1).max(20),
      gender: z.enum(['未设置', '男', '女', '其他']),
    }),
  );
  mutation(
    app,
    services,
    'changePassword',
    '/api/password',
    z.object({ current: passwordSchema, password: newPasswordSchema }),
  );
  mutation(app, services, 'createProduct', '/api/admin/products', productSchema);
  mutation(
    app,
    services,
    'updateProduct',
    '/api/admin/products/:id',
    productSchema.extend({ version: z.number().int().positive() }),
  );
  mutation(
    app,
    services,
    'verifyOrder',
    '/api/admin/verify',
    z.object({ code: z.string().trim().min(1).max(32) }),
  );
}
