/** Transparent, configurable importance ranking for clustered events. */

export type ImportanceTier = 'critical' | 'high' | 'medium' | 'low';

export interface RankingInput {
  baseImportance: number;
  sourceCount: number;
  distinctSourceClasses: number;
  category: string;
  title: string;
  summary: string;
  hasOfficialSource: boolean;
  hasIndependentPress: boolean;
  hasAcademicSource: boolean;
}

export interface RankingWeights {
  technical: number;
  novelty: number;
  impact: number;
  credibility: number;
  corroboration: number;
  urgency: number;
}

export const DEFAULT_WEIGHTS: RankingWeights = {
  technical: 0.22,
  novelty: 0.18,
  impact: 0.2,
  credibility: 0.15,
  corroboration: 0.15,
  urgency: 0.1,
};

const SECURITY_RE = /cve-\d|vulnerabilit|zero.?day|ransomware|exploit|security advisory|actively exploited|patch now/i;
const MODEL_RE = /\b(llm|model|gpt|qwen|llama|mistral|gemini|claude|open.?weight|benchmark)\b/i;
const RELEASE_RE = /\b(launch|release|announces|introduces|ga\b|generally available|v\d+\.\d+)\b/i;

export function scoreEvent(input: RankingInput, weights: RankingWeights = DEFAULT_WEIGHTS): {
  score: number;
  tier: ImportanceTier;
  components: Record<string, number>;
} {
  const text = `${input.title} ${input.summary}`;
  const technical = clamp01(
    (input.baseImportance / 5) * 0.5 +
      (MODEL_RE.test(text) || /gpu|cuda|framework|sdk|api|runtime/i.test(text) ? 0.35 : 0.1) +
      (input.hasAcademicSource ? 0.15 : 0)
  );
  const novelty = clamp01(RELEASE_RE.test(text) ? 0.75 : input.baseImportance >= 4 ? 0.7 : 0.35);
  const impact = clamp01(
    Math.min(1, input.sourceCount / 4) * 0.4 +
      (SECURITY_RE.test(text) ? 0.5 : 0.2) +
      (input.category.includes('security') ? 0.2 : 0)
  );
  const credibility = clamp01(
    (input.hasOfficialSource ? 0.35 : 0.1) +
      (input.hasIndependentPress ? 0.35 : 0.1) +
      (input.hasAcademicSource ? 0.2 : 0) +
      Math.min(0.2, input.distinctSourceClasses * 0.1)
  );
  // Multiple reprints of one press release ≠ independent corroboration
  const corroboration = clamp01(
    input.hasIndependentPress && input.hasOfficialSource
      ? 0.75
      : input.distinctSourceClasses >= 2
        ? 0.55
        : input.sourceCount >= 2
          ? 0.35
          : 0.15
  );
  const urgency = clamp01(SECURITY_RE.test(text) || input.baseImportance >= 4 ? 0.85 : input.baseImportance >= 3 ? 0.45 : 0.2);

  const components = { technical, novelty, impact, credibility, corroboration, urgency };
  const score =
    components.technical * weights.technical +
    components.novelty * weights.novelty +
    components.impact * weights.impact +
    components.credibility * weights.credibility +
    components.corroboration * weights.corroboration +
    components.urgency * weights.urgency;

  let tier: ImportanceTier = 'low';
  if (score >= 0.72 || (SECURITY_RE.test(text) && input.baseImportance >= 4)) tier = 'critical';
  else if (score >= 0.55) tier = 'high';
  else if (score >= 0.38) tier = 'medium';

  return { score: Number(score.toFixed(4)), tier, components };
}

export function reportSectionForCategory(category: string, title: string, summary: string): string {
  const text = `${category} ${title} ${summary}`.toLowerCase();
  if (/security|cve|vulnerabilit|ransomware|cisa/.test(text)) return 'cybersecurity';
  if (/india|indian|hindi|upi|aadhaar|dpi/.test(text)) return 'india';
  if (/arxiv|paper|preprint|research|benchmark|rlhf|transformer/.test(text)) return 'research';
  if (/gpu|cpu|npu|hardware|nvidia|amd|accelerator|datacenter|inference chip/.test(text)) return 'hardware';
  if (/aws|azure|cloud|kubernetes|docker|cloudflare|serverless|infra/.test(text)) return 'infrastructure';
  if (/llm|model|openai|qwen|llama|mistral|gemini|huggingface|ollama|agent/.test(text)) return 'ai';
  if (/sdk|api|framework|typescript|python|github|ide|library|runtime|node|rust/.test(text)) return 'software';
  if (/quantum|robot|ar\/vr|spatial|biotech|autonomous/.test(text)) return 'emerging';
  return 'additional';
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

export function isCriticalSecurityStory(title: string, summary: string, category: string, importance: number): boolean {
  if (importance < 4) return false;
  const text = `${category} ${title} ${summary}`;
  return SECURITY_RE.test(text);
}
