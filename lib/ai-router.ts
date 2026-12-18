// /lib/ai-router.ts
// Verified live working models across Groq and Google Gemini.

import { GoogleGenerativeAI } from '@google/generative-ai';
import Groq from 'groq-sdk';
import type { AIProvider, QueryMode, RouterResult } from './types';
import { logger, persistError } from './logger';
import { checkProviderBudget, trackProviderTokens } from './ratelimit';

// ── Verified working model strings ───────────────────────────────────────────
export const MODELS: Record<AIProvider, string> = {
  groq_70b:    'openai/gpt-oss-120b',
  groq_8b:     'openai/gpt-oss-20b',
  groq_qwen:   'qwen/qwen3.8-27b',
  groq_27b:    'qwen/qwen3.8-27b',
  groq_120b:   'openai/gpt-oss-120b',
  gemini_p:    'gemini-3.6-flash',
  gemini_f:    'gemini-3.5-flash',
  gemini_lite: 'gemini-3.5-flash-lite',
} as const;

// ── Routes (scan mode is handled in /api/scan/route.ts) ──────────────────────
export const ROUTES: Record<QueryMode, AIProvider[]> = {
  code:     ['groq_70b',  'groq_qwen', 'gemini_f',    'gemini_lite'],
  error:    ['groq_70b',  'groq_qwen', 'gemini_f',    'gemini_lite'],
  concept:  ['groq_8b',   'groq_qwen', 'gemini_lite', 'gemini_f'],
  verilog:  ['groq_120b', 'gemini_p',  'groq_qwen'],
  project:  ['gemini_p',  'groq_120b', 'gemini_f'],
  research: ['gemini_p',  'groq_120b', 'gemini_f'],
};

// Year 3-4 concept override
const CONCEPT_Y34_PROVIDERS: AIProvider[] = ['groq_70b', 'gemini_p', 'gemini_f'];

// ── Main export ──────────────────────────────────────────────────────────────
export async function generate(
  mode:              QueryMode,
  system:            string,
  user:              string,
  requestId:         string,
  yearOfStudy?:      number,
  overrideProviders?: AIProvider[],
): Promise<RouterResult> {
  let providers: AIProvider[];
  if (overrideProviders) {
    providers = overrideProviders;
  } else if (mode === 'concept' && yearOfStudy && yearOfStudy >= 3) {
    providers = CONCEPT_Y34_PROVIDERS;
  } else {
    providers = ROUTES[mode];
  }

  let lastError: Error | null = null;

  for (const provider of providers) {
    const hasBudget = await checkProviderBudget(provider);
    if (!hasBudget) {
      const next = providers[providers.indexOf(provider) + 1];
      logger.fallback(requestId, 'budget_check', provider, 'daily_budget_exhausted', next);
      continue;
    }

    const start = Date.now();
    try {
      const { text, tokens } = await callProvider(provider, system, user);
      const latency = Date.now() - start;

      if (tokens > 0) {
        trackProviderTokens(provider, tokens).catch(() => {});
      }

      logger.modelCall(requestId, provider, MODELS[provider], 'success', {
        latency_ms: latency, tokens,
      });

      return {
        text,
        provider,
        model:       MODELS[provider],
        latency_ms:  latency,
        tokens_used: tokens,
      };
    } catch (err: unknown) {
      lastError = err instanceof Error ? err : new Error(String(err));
      const e = err as { status?: number; statusCode?: number; code?: string; message?: string };

      const isRateLimit =
        e?.status === 429 ||
        e?.statusCode === 429 ||
        e?.code === 'rate_limit_exceeded' ||
        e?.message?.toLowerCase().includes('rate limit') ||
        e?.message?.toLowerCase().includes('rate_limit');

      const isUnavailable =
        e?.status === 503 || e?.status === 502 ||
        e?.message?.toLowerCase().includes('unavailable');

      const reason = isRateLimit
        ? 'rate_limited'
        : isUnavailable
        ? 'service_unavailable'
        : 'provider_error';

      logger.modelCall(requestId, provider, MODELS[provider], 'fallback', {
        error_type: lastError.name,
        error_msg:  lastError.message,
        reason,
        http_status: e?.status,
      });

      await persistError({
        request_id: requestId,
        stage:      'model_call',
        status:     'failure',
        provider,
        model:      MODELS[provider],
        error_type: lastError.name,
        error_msg:  lastError.message,
      });

      const nextIdx = providers.indexOf(provider) + 1;
      if (nextIdx < providers.length) {
        logger.fallback(requestId, 'model_call', provider, reason, providers[nextIdx]);
      }
      continue;
    }
  }

  throw new Error(
    `All providers exhausted for mode '${mode}'. Last error: ${lastError?.message ?? 'unknown'}`
  );
}

// ── Provider implementations ─────────────────────────────────────────────────
async function callProvider(
  provider: AIProvider,
  system:   string,
  user:     string,
): Promise<{ text: string; tokens: number }> {
  const messages = [
    { role: 'system' as const, content: system },
    { role: 'user'   as const, content: user },
  ];

  // ── GROQ ───────────────────────────────────────────────────────────────────
  if (['groq_70b', 'groq_8b', 'groq_qwen', 'groq_27b', 'groq_120b'].includes(provider)) {
    const groq = new Groq({ apiKey: process.env.GROQ_API_KEY! });
    const res  = await groq.chat.completions.create({
      model:       MODELS[provider],
      messages,
      max_tokens:  provider === 'groq_8b' ? 1200 : 2500,
      temperature: 0.1,
    });
    return {
      text:   res.choices[0]?.message?.content ?? '',
      tokens: res.usage?.total_tokens ?? 0,
    };
  }

  // ── GEMINI ─────────────────────────────────────────────────────────────────
  if (['gemini_p', 'gemini_f', 'gemini_lite'].includes(provider)) {
    const genAI  = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);
    const model  = genAI.getGenerativeModel({ model: MODELS[provider] });
    const result = await model.generateContent([{ text: system }, { text: user }]);
    const tokens = result.response.usageMetadata?.totalTokenCount ?? 0;
    return { text: result.response.text(), tokens };
  }

  throw new Error(`Unknown provider: ${provider}`);
}

// ── Vision-specific Gemini call (used by scan route) ─────────────────────────
const VISION_MODELS: AIProvider[] = ['gemini_p', 'gemini_f', 'gemini_lite'];

export async function callGeminiVision(
  imageBase64: string,
  mimeType:    string,
  system:      string,
  userPrompt:  string,
  requestId:   string,
): Promise<{ text: string; model: string }> {
  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);
  let lastError: Error | null = null;

  for (const providerKey of VISION_MODELS) {
    try {
      const hasBudget = await checkProviderBudget(providerKey);
      if (!hasBudget) {
        logger.fallback(requestId, 'model_call', providerKey, 'vision_budget_exhausted');
        continue;
      }
      const model = genAI.getGenerativeModel({ model: MODELS[providerKey] });
      const result = await model.generateContent([
        { text: system },
        { inlineData: { data: imageBase64, mimeType } },
        { text: userPrompt },
      ]);
      logger.modelCall(requestId, providerKey, MODELS[providerKey], 'success');
      return { text: result.response.text(), model: MODELS[providerKey] };
    } catch (err: unknown) {
      lastError = err instanceof Error ? err : new Error(String(err));
      const e = err as { status?: number; message?: string };
      const isRetryable =
        e?.status === 429 ||
        e?.status === 503 ||
        e?.message?.includes('model not found') ||
        e?.message?.includes('not found');
      logger.modelCall(requestId, providerKey, MODELS[providerKey], isRetryable ? 'fallback' : 'failure', {
        error_msg: lastError.message,
      });
      if (isRetryable) continue;
      throw err;
    }
  }
  throw new Error(`All vision models failed. Last: ${lastError?.message}`);
}
