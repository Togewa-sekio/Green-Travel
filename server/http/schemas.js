import { z } from 'zod';
import { MODES } from '../domain/travel.js';
export const usernameSchema = z.string().regex(/^[a-zA-Z0-9_]{3,24}$/);
export const passwordSchema = z.string().min(8).max(128);
export const newPasswordSchema = passwordSchema.regex(/[a-zA-Z]/, '密码必须包含至少一个英文字母');
export const registrationSchema = z.object({
  username: usernameSchema,
  password: newPasswordSchema,
  name: z.string().trim().min(1).max(20),
});
export const loginSchema = z.object({ username: usernameSchema, password: passwordSchema });
export const productSchema = z.object({
  name: z.string().trim().min(1).max(40),
  description: z.string().trim().max(120),
  price: z.number().int().min(1).max(100000),
  stock: z.number().int().min(0).max(100000),
  category: z.enum(['生活好物', '学习办公', '出行装备']),
  image: z.enum([
    'photo-1602143407151-7111542de6e8',
    'photo-1531346878377-a5be20888e57',
    'photo-1590874103328-eac38a683ce7',
    'photo-1576435728678-68d0fbf94e91',
  ]),
  active: z.boolean(),
});
export const tripSchema = z.object({
  mode: z.enum(MODES.map((x) => x.id)),
  km: z
    .number()
    .min(0.01)
    .max(200)
    .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 0.00001),
  startedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
  endedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
});
export const kilograms = z
  .number()
  .positive()
  .max(10000)
  .refine((n) => Math.abs(n * 1000 - Math.round(n * 1000)) < 0.00001);
export const challengeSchema = z.object({
  name: z.string().trim().min(1).max(40),
  description: z.string().trim().max(200),
  startsAt: z.string(),
  endsAt: z.string(),
  targetKg: kilograms,
  rewardPoints: z.number().int().min(0).max(10000),
});
