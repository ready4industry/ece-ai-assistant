// /lib/dynamic-router.ts — Allocation decision matrix
// Determines which working AI provider to use based on intent, year, and content type.

import type { IntentType, YearOfStudy, AIProvider } from './types';

interface AllocationDecision {
  primary:   AIProvider;
  fallbacks: AIProvider[];
  max_tokens: number;
  reason:    string;
}

export function getAllocation(
  intent:    IntentType,
  year:      YearOfStudy,
  contextLength: number,
  hasImage:  boolean,
): AllocationDecision {
  // Image analysis always routes to Gemini Vision
  if (hasImage) {
    return {
      primary:    'gemini_p',
      fallbacks:  ['gemini_f', 'gemini_lite'],
      max_tokens: 1500,
      reason:     'image_analysis_requires_vision_model',
    };
  }

  // Research queries -> Gemini 3.6 Flash primary with Groq 120B fallback
  if (intent === 'research_help') {
    return {
      primary:    'gemini_p',
      fallbacks:  ['groq_120b', 'gemini_f'],
      max_tokens: 3000,
      reason:     'research_synthesis_high_quality_primary',
    };
  }

  // Code generation for Y3-4 -> larger reasoning model
  if (intent === 'code_request' && year >= 3) {
    return {
      primary:    'groq_70b',
      fallbacks:  ['groq_qwen', 'gemini_f'],
      max_tokens: 2500,
      reason:     'y3_y4_code_requires_larger_model',
    };
  }

  // Code for Y1-2 -> fast Qwen 3.8 27B primary
  if (intent === 'code_request') {
    return {
      primary:    'groq_qwen',
      fallbacks:  ['groq_70b', 'gemini_lite'],
      max_tokens: 1500,
      reason:     'y1_y2_code_fast_primary',
    };
  }

  // Verilog review -> Groq 120B primary with Gemini 3.6 Flash fallback
  if (intent === 'verilog_review') {
    return {
      primary:    'groq_120b',
      fallbacks:  ['gemini_p', 'groq_qwen'],
      max_tokens: 2000,
      reason:     'verilog_rtl_requires_strong_reasoning',
    };
  }

  // Error analysis -> Groq 120B fast and accurate
  if (intent === 'error_analysis') {
    return {
      primary:    'groq_70b',
      fallbacks:  ['groq_qwen', 'gemini_f'],
      max_tokens: 1500,
      reason:     'error_analysis_groq_primary',
    };
  }

  // Project and design -> Gemini 3.6 Flash for planning depth
  if (intent === 'project_help' || intent === 'design_request') {
    return {
      primary:    'gemini_p',
      fallbacks:  ['groq_120b', 'gemini_f'],
      max_tokens: 3000,
      reason:     'project_planning_gemini_primary',
    };
  }

  // Long context (>6000 chars) -> Gemini Flash
  if (contextLength > 6000) {
    return {
      primary:    'gemini_p',
      fallbacks:  ['gemini_f', 'groq_120b'],
      max_tokens: 2000,
      reason:     'long_context_gemini_primary',
    };
  }

  // Y3-4 concept/derivation -> Groq 120B
  if (year >= 3 && (intent === 'derivation' || intent === 'concept_explanation')) {
    return {
      primary:    'groq_70b',
      fallbacks:  ['gemini_p', 'gemini_f'],
      max_tokens: 2000,
      reason:     'y3_y4_concept_groq_120b',
    };
  }

  // Y1-2 concept/definition -> fast Qwen / 20B
  return {
    primary:    'groq_qwen',
    fallbacks:  ['groq_8b', 'gemini_lite'],
    max_tokens: 1200,
    reason:     'default_y1_y2_concept_fast',
  };
}
