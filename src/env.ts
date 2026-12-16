import { config as loadDotenv } from 'dotenv';

loadDotenv();

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not configured`);
  }
  return value;
}

function intOr(name: string, fallback: number): number {
  const raw = Number(process.env[name] ?? fallback);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? '',
  port: Number(required('PORT')),
  db: {
    host: required('DB_HOST'),
    port: Number(required('DB_PORT')),
    username: required('DB_USERNAME'),
    password: required('DB_PASSWORD'),
    database: required('DB_DATABASE'),
  },
  mongodbUri: required('MONGODB_URI'),
  /**
   * 프로덕션 포함 항상 true.
   * 이번 변경에서 값을 바꾸지 않는다. (synchronize 끄기는 범위 밖)
   */
  typeormSynchronize: true,
  jwtSecret: required('JWT_SECRET'),
  jwtAccessExpires: process.env.JWT_ACCESS_EXPIRES ?? '15m',
  openaiApiKey: process.env.OPENAI_API_KEY ?? '',
  openaiEmbeddingModel:
    process.env.OPENAI_EMBEDDING_MODEL ?? 'text-embedding-3-small',
  openaiEmbeddingDimensions: intOr('OPENAI_EMBEDDING_DIMENSIONS', 512),
  openaiCommentModel: process.env.OPENAI_COMMENT_MODEL ?? 'gpt-4o-mini',
  smtp: {
    host: process.env.SMTP_HOST ?? '',
    port: Number(process.env.SMTP_PORT ?? '587'),
    user: process.env.SMTP_USER ?? '',
    pass: process.env.SMTP_PASS ?? '',
    from: process.env.SMTP_FROM ?? '',
  },
  corsAllowedOrigins: (process.env.CORS_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0),
};
