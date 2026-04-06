import { Router } from 'express';
import { getRedis } from '../config/redis.js';

const router = Router();

router.get('/', async (_req, res) => {
  let redisStatus: 'connected' | 'disconnected' = 'disconnected';

  try {
    const redis = getRedis();
    const pong = await redis.ping();
    if (pong === 'PONG') {
      redisStatus = 'connected';
    }
  } catch {
    redisStatus = 'disconnected';
  }

  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    redis: redisStatus,
  });
});

export const healthRouter: Router = router;
