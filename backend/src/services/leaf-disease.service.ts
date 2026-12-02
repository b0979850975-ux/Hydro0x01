import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateEnv } from '../config/env.js'

export interface DiseaseDetection {
  classId: number
  className: string
  confidence: number
  box: number[]
  abnormal: boolean
}

export interface DiseaseInferenceResult {
  capturedAt: string
  detections: DiseaseDetection[]
  abnormal: boolean
  alertThreshold: number
  imageUrl: string
  inputWidth: number
  inputHeight: number
}

interface WorkerMessage extends Partial<DiseaseInferenceResult> {
  type: 'ready' | 'result' | 'error' | 'startup_error'
  error?: string
}

const env = validateEnv()
const moduleDirectory = path.dirname(fileURLToPath(import.meta.url))
const backendDirectory = path.resolve(moduleDirectory, '../../')
const repositoryDirectory = path.resolve(backendDirectory, '..')
const modelPath = path.resolve(repositoryDirectory, env.DISEASE_MODEL_PATH)
const workerPath = path.join(backendDirectory, 'scripts', 'leaf_disease_worker.py')
const imagePath = path.resolve(repositoryDirectory, env.DISEASE_IMAGE_PATH)
const resultPath = path.join(path.dirname(imagePath), 'latest-result.json')

let worker: ChildProcessWithoutNullStreams | null = null
let readyPromise: Promise<void> | null = null
let pendingInference: { resolve: (value: DiseaseInferenceResult) => void; reject: (reason: Error) => void } | null = null
let currentResult: DiseaseInferenceResult | null = null
let workerAvailable = false

async function persistResult(result: DiseaseInferenceResult): Promise<void> {
  currentResult = result
  await mkdir(path.dirname(resultPath), { recursive: true })
  const temporary = `${resultPath}.tmp`
  await writeFile(temporary, JSON.stringify(result), 'utf8')
  await rename(temporary, resultPath)
}

function handleMessage(line: string, resolveReady: () => void, rejectReady: (error: Error) => void): void {
  let message: WorkerMessage
  try {
    message = JSON.parse(line) as WorkerMessage
  } catch {
    console.error('Invalid JSON from leaf-disease inference worker')
    return
  }
  if (message.type === 'ready') {
    workerAvailable = true
    resolveReady()
    return
  }
  if (message.type === 'startup_error') {
    workerAvailable = false
    const error = new Error(message.error || 'Model worker failed to start')
    rejectReady(error)
    pendingInference?.reject(error)
    pendingInference = null
    return
  }
  if (message.type === 'result' && message.capturedAt && message.detections) {
    const result: DiseaseInferenceResult = {
      capturedAt: message.capturedAt,
      detections: message.detections,
      abnormal: message.abnormal === true,
      alertThreshold: message.alertThreshold ?? env.DISEASE_ALERT_THRESHOLD,
      imageUrl: message.imageUrl ?? '/api/disease-detection/latest/image',
      inputWidth: message.inputWidth ?? 640,
      inputHeight: message.inputHeight ?? 640,
    }
    void persistResult(result).then(() => {
      pendingInference?.resolve(result)
      pendingInference = null
    }).catch((error: unknown) => {
      pendingInference?.reject(error instanceof Error ? error : new Error(String(error)))
      pendingInference = null
    })
    return
  }
  if (message.type === 'error') {
    const error = new Error(message.error || 'Leaf-disease inference failed')
    if (pendingInference) {
      pendingInference.reject(error)
      pendingInference = null
    } else {
      rejectReady(error)
    }
  }
}

export async function startDiseaseInference(): Promise<void> {
  if (workerAvailable) return
  if (readyPromise) return readyPromise

  readyPromise = new Promise<void>((resolve, reject) => {
    let settled = false
    const resolveOnce = () => { if (!settled) { settled = true; clearTimeout(timeout); resolve() } }
    const rejectOnce = (error: Error) => { if (!settled) { settled = true; clearTimeout(timeout); reject(error) } }
    const timeout = setTimeout(() => rejectOnce(new Error('Timed out while loading leaf-disease model')), 30_000)
    worker = spawn(env.DISEASE_PYTHON, [workerPath, modelPath, imagePath, String(env.DISEASE_CAMERA_INDEX), String(env.DISEASE_ALERT_THRESHOLD)], {
      cwd: repositoryDirectory,
      env: process.env,
      stdio: 'pipe',
    })
    const lines = createInterface({ input: worker.stdout })
    lines.on('line', (line) => handleMessage(line, resolveOnce, rejectOnce))
    worker.stderr.on('data', (chunk: Buffer) => console.error(`[leaf-disease-worker] ${chunk.toString().trim()}`))
    worker.on('error', (error) => {
      workerAvailable = false
      rejectOnce(error)
    })
    worker.on('exit', (code) => {
      workerAvailable = false
      worker = null
      readyPromise = null
      const error = new Error(`Leaf-disease inference worker exited (${code ?? 'unknown'})`)
      rejectOnce(error)
      pendingInference?.reject(error)
      pendingInference = null
    })
  }).catch((error: unknown) => {
    readyPromise = null
    console.error('Leaf-disease model is unavailable; inference endpoints will return 503:', error)
  })

  await readyPromise
}

export async function runDiseaseInference(): Promise<DiseaseInferenceResult> {
  await startDiseaseInference()
  if (!workerAvailable || !worker) throw new Error('Leaf-disease model worker is unavailable')
  if (pendingInference) throw new Error('An inference is already in progress')

  return new Promise<DiseaseInferenceResult>((resolve, reject) => {
    const timeout = setTimeout(() => {
      if (pendingInference) {
        pendingInference.reject(new Error('Camera inference timed out'))
        pendingInference = null
      }
    }, 120_000)
    pendingInference = {
      resolve: (result) => { clearTimeout(timeout); resolve(result) },
      reject: (error) => { clearTimeout(timeout); reject(error) },
    }
    worker!.stdin.write(`${JSON.stringify({ action: 'infer' })}\n`, (error) => {
      if (error && pendingInference) {
        pendingInference.reject(error)
        pendingInference = null
      }
    })
  })
}

export async function getLatestDiseaseResult(): Promise<DiseaseInferenceResult | null> {
  if (currentResult) return currentResult
  try {
    currentResult = JSON.parse(await readFile(resultPath, 'utf8')) as DiseaseInferenceResult
    return currentResult
  } catch {
    return null
  }
}

export async function readLatestDiseaseImage(): Promise<Buffer | null> {
  try {
    return await readFile(imagePath)
  } catch {
    return null
  }
}

export async function closeDiseaseInference(): Promise<void> {
  worker?.kill('SIGTERM')
  worker = null
  workerAvailable = false
}
