import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

function formatCommitHash(raw: string | undefined): string {
  if (!raw || !raw.trim()) return 'YOUR_COMMIT_HASH';
  const cleaned = raw.trim();
  if (/^[0-9a-f]{40}$/i.test(cleaned)) {
    return cleaned.slice(0, 7);
  }
  return cleaned;
}

export const env = {
  PORT: Number(process.env.PORT) || 4000,
  NODE_ENV: process.env.NODE_ENV || 'development',
  ROLL_NO: process.env.ROLL_NO?.trim() || 'YOUR_ROLL_NUMBER',
  COMMIT_HASH: formatCommitHash(
    process.env.COMMIT_HASH || process.env.RENDER_GIT_COMMIT
  ),
  FRONTEND_URL: (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, ''),
  CORS_ALLOWED_ORIGINS: (
    process.env.CORS_ALLOWED_ORIGINS ||
    process.env.FRONTEND_URL ||
    'http://localhost:5173'
  )
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean),
  BACKEND_PUBLIC_URL: (
    process.env.BACKEND_PUBLIC_URL ||
    process.env.RENDER_EXTERNAL_URL ||
    `http://localhost:${Number(process.env.PORT) || 4000}`
  ).replace(/\/$/, ''),
  SUPABASE_URL: process.env.SUPABASE_URL?.trim() || '',
  SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY?.trim() || '',
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '',
};

export function assertSupabaseConfigured(): void {
  const missing: string[] = [];
  if (!env.SUPABASE_URL) missing.push('SUPABASE_URL');
  if (!env.SUPABASE_SERVICE_ROLE_KEY) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  if (!env.SUPABASE_ANON_KEY) missing.push('SUPABASE_ANON_KEY');
  if (missing.length > 0) {
    throw new Error(
      `Missing required Supabase environment variables: ${missing.join(', ')}`
    );
  }
}
