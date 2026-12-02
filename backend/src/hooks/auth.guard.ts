import { timingSafeEqual } from 'node:crypto';
import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { validateEnv } from '../config/env.js';

const env = validateEnv();

function validDiseaseApiKey(candidate: string | string[] | undefined): boolean {
  if (typeof candidate !== 'string' || !env.DISEASE_DETECTION_API_KEY) return false;
  const provided = Buffer.from(candidate);
  const expected = Buffer.from(env.DISEASE_DETECTION_API_KEY);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

/**
 * Authentication Guard Hook
 * Decorates verifyAuth on the fastify instance.
 */
export async function authGuard(fastify: FastifyInstance) {
  fastify.decorate('verifyAuth', async function (request: FastifyRequest, reply: FastifyReply) {
    try {
      await request.jwtVerify()
    } catch (err) {
      reply.status(401).send({ error: 'Unauthorized: Invalid or missing token' })
    }
  });

  // API routes require JWT, except auth endpoints and health. The scheduled
  // inference endpoint additionally accepts a dedicated deployment API key.
  fastify.addHook('onRequest', async (request, reply) => {
    const url = request.url;
    if (
      url.startsWith('/api/auth/login') ||
      url.startsWith('/api/auth/setup') ||
      url.startsWith('/health') ||
      !url.startsWith('/api')
    ) return;

    if (url.split('?')[0] === '/api/disease-detection/run' && validDiseaseApiKey(request.headers['x-api-key'])) return;
    await (fastify as any).verifyAuth(request, reply);
  });
}
