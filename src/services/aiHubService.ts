/**
 * Lantern - hazard report assessment.
 *
 * Runs entirely on the device (keyword + category heuristics); nothing is sent anywhere.
 * Previously this called Google Gemini / xAI / Groq straight from the browser, which would have
 * shipped API keys in the public bundle and sent users' photos and locations to those providers,
 * and asked an LLM to "report live road closures" (which it cannot know). Any future AI assessment
 * must run behind the backend with explicit user consent.
 */

import { AppLanguage } from '../types/routing';
import { aiRiskService } from './aiRiskService';

export interface GeminiHazardInput {
  title: string;
  description: string;
  category: string;
  customCategory?: string;
  photoDataUrl?: string | null; // base64 JPEG/PNG
  coordinates: [number, number];
  language?: AppLanguage;
}

export interface GeminiHazardResult {
  verified: boolean;
  severityScore: number; // 0.0 to 1.0 (calibrated for SafetyFeatureVector.activeHazardSeverity)
  urgency: 'high' | 'medium' | 'low';
  confidence: number; // 0 to 100
  isSpamOrFake: boolean;
  detectedHazardType: string;
  photoAssessment: string;
  estimatedLuxLevel: 'pitch_black' | 'dimly_lit' | 'adequately_lit' | 'bright_daylight';
  explanation: string;
  source: 'gemini-multimodal' | 'local-heuristic-engine';
}


class AIHubService {
  /** Local, on-device estimate of a report's severity. Never claims verification. */
  public async verifyHazardReport(
    input: GeminiHazardInput,
    _signal?: AbortSignal
  ): Promise<GeminiHazardResult> {
    return this.fallbackHazardVerification(input);
  }

  private fallbackHazardVerification(input: GeminiHazardInput): GeminiHazardResult {
    const heuristic = aiRiskService.evaluateRisk({
      title: input.title,
      description: input.description,
      category: input.category,
      customCategory: input.customCategory,
      hasPhoto: Boolean(input.photoDataUrl),
      coordinates: input.coordinates
    });

    const severity = Math.max(0.15, Math.min(0.95, heuristic.riskScore / 100));

    return {
      verified: false,
      severityScore: Number(severity.toFixed(2)),
      urgency: heuristic.urgency,
      confidence: heuristic.confidence,
      isSpamOrFake: false,
      detectedHazardType: input.category,
      photoAssessment: input.photoDataUrl ? 'Photo attached (not analysed automatically)' : 'No photo attached',
      estimatedLuxLevel: input.category === 'broken_lamp' ? 'pitch_black' : 'dimly_lit',
      explanation: heuristic.rationale,
      source: 'local-heuristic-engine'
    };
  }
}

export const aiHubService = new AIHubService();
export default aiHubService;
