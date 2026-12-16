import { ServiceUnavailableException } from '@nestjs/common';
import OpenAI from 'openai';
import { env } from './env';

let openAIClient: OpenAI | null = null;

export function getOpenAIClient(): OpenAI {
  if (!env.openaiApiKey) {
    throw new ServiceUnavailableException('OPENAI_API_KEY is not configured');
  }
  if (!openAIClient) {
    openAIClient = new OpenAI({ apiKey: env.openaiApiKey });
  }
  return openAIClient;
}

export function embeddingModel(): string {
  return env.openaiEmbeddingModel;
}

export function embeddingDimensions(): number {
  return env.openaiEmbeddingDimensions;
}

export function commentModel(): string {
  return env.openaiCommentModel;
}

export async function createEmbedding(input: string): Promise<number[]> {
  const response = await getOpenAIClient().embeddings.create({
    model: embeddingModel(),
    input,
    dimensions: embeddingDimensions(),
  });
  const embedding = response.data[0]?.embedding;
  if (!embedding) {
    throw new ServiceUnavailableException('Embedding response is empty');
  }
  return embedding;
}
