import { timingSafeEqual } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { ZodTypeProvider } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { validateEnv } from '../../config/env.js'
import { getLatestDiseaseResult, readLatestDiseaseImage, runDiseaseInference } from '../../services/leaf-disease.service.js'

const env = validateEnv()

function validCronKey(candidate: string | string[] | undefined): boolean {
  if (typeof candidate !== 'string' || !env.DISEASE_DETECTION_API_KEY) return false
  const actual = Buffer.from(candidate)
  const expected = Buffer.from(env.DISEASE_DETECTION_API_KEY)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export async function diseaseDetectionRoutes(fastify: FastifyInstance) {
  const app = fastify.withTypeProvider<ZodTypeProvider>()

  app.post('/api/disease-detection/run', {
    schema: { headers: z.object({ 'x-api-key': z.string().optional() }).passthrough() },
  }, async (request, reply) => {
    if (request.headers['x-api-key'] !== undefined && !validCronKey(request.headers['x-api-key'])) {
      return reply.status(401).send({ error: 'Invalid disease-detection API key' })
    }
    try {
      return await runDiseaseInference()
    } catch (error) {
      app.log.error({ err: error }, 'Leaf-disease inference failed')
      return reply.status(503).send({ error: error instanceof Error ? error.message : 'Inference unavailable' })
    }
  })

  app.get('/api/disease-detection/latest', async (_request, reply) => {
    const result = await getLatestDiseaseResult()
    if (!result) return reply.status(404).send({ error: 'No leaf-disease inference result yet' })
    return result
  })

  app.get('/api/disease-detection/latest/image', async (_request, reply) => {
    const image = await readLatestDiseaseImage()
    if (!image) return reply.status(404).send({ error: 'No annotated camera image available yet' })
    return reply.type('image/jpeg').header('Cache-Control', 'no-store').send(image)
  })
}
