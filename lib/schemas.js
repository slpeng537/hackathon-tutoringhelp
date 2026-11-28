import { z } from 'zod';

export const questionSchema = z.object({
  question: z.string().min(5).max(3000),
  conditions: z.array(z.string().max(1000)).max(10),
  choices: z.array(z.string().min(1).max(500)).max(5),
  answerFormat: z.enum(['객관식', '단답형']),
});
export const recognitionSchema = questionSchema.extend({
  needsClearer: z.boolean(),
  concerns: z.array(z.string().max(500)).max(10),
});
export const analysisSchema = z.object({
  answer: z.string(), solution: z.array(z.string()),
  insight: z.string(), clues: z.array(z.string()), caseSplits: z.array(z.string()),
  calculation: z.string(), domain: z.string(), solutionCount: z.string(),
  endpoints: z.string(), answerFormat: z.enum(['객관식', '단답형']),
  difficulty: z.enum(['easy', 'average', 'hard']), pitfalls: z.array(z.string()).max(8),
});
export const candidateSchema = questionSchema.extend({
  answer: z.string().min(1), solution: z.array(z.string()).min(1).max(15),
  changes: z.array(z.string()).min(1).max(10),
});
export const blindSchema = z.object({
  answer: z.string(), reasoning: z.array(z.string()),
  correctChoiceIndices: z.array(z.number().int()),
  conclusive: z.boolean(), errors: z.array(z.string()),
});
export const comparisonSchema = z.object({
  sameInsight: z.boolean(), comparableDifficulty: z.boolean(), sameAnswerFormat: z.boolean(),
  knownErrors: z.array(z.string()), checks: z.array(z.string()), needsReview: z.array(z.string()),
});
