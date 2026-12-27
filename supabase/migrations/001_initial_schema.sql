-- ============================================================================
-- CampusDrive — Migration 001: Initial Database Schema
-- ABES Cloud Hackathon 2026 | Problem 3
-- Target: Supabase PostgreSQL (Free Tier)
-- ============================================================================

-- Enable UUID generation extension (already enabled in Supabase by default)
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. profiles (mirrors Supabase auth.users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id          UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email       TEXT NOT NULL UNIQUE,
  full_name   TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Automatically create a profile row whenever a new user signs up in Supabase Auth
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', split_part(COALESCE(NEW.email, 'User'), '@', 1))
  )
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 2. tenants (each ABES club or department is an isolated tenant)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tenants (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL CHECK (char_length(trim(name)) >= 2),
  slug        TEXT NOT NULL UNIQUE,
  description TEXT DEFAULT '',
  owner_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 3. tenant_members (maps users to tenants with role: 'owner' | 'member')
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tenant_members (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  joined_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_tenant_members_user_id ON public.tenant_members(user_id);
CREATE INDEX IF NOT EXISTS idx_tenant_members_tenant_id ON public.tenant_members(tenant_id);

-- ----------------------------------------------------------------------------
-- 4. invite_codes (owners generate codes so members can join a tenant)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.invite_codes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  code        TEXT NOT NULL UNIQUE,
  created_by  UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role        TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member')),
  max_uses    INTEGER CHECK (max_uses IS NULL OR max_uses > 0),
  uses_count  INTEGER NOT NULL DEFAULT 0 CHECK (uses_count >= 0),
  expires_at  TIMESTAMPTZ,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_invite_codes_tenant_id ON public.invite_codes(tenant_id);
CREATE INDEX IF NOT EXISTS idx_invite_codes_code ON public.invite_codes(code);

-- ----------------------------------------------------------------------------
-- 5. files (logical file records, unique by filename per tenant)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.files (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name                    TEXT NOT NULL,
  mime_type               TEXT NOT NULL,
  extension               TEXT NOT NULL,
  owner_id                UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  current_version_id      UUID NULL,
  current_version_number  INTEGER NOT NULL DEFAULT 1 CHECK (current_version_number >= 1),
  size_bytes              BIGINT NOT NULL CHECK (size_bytes >= 0),
  content_hash            TEXT NOT NULL,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name)
);

CREATE INDEX IF NOT EXISTS idx_files_tenant_id ON public.files(tenant_id);
CREATE INDEX IF NOT EXISTS idx_files_tenant_updated ON public.files(tenant_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_files_tenant_hash ON public.files(tenant_id, content_hash);

-- ----------------------------------------------------------------------------
-- 6. file_versions (stores up to 3 latest versions per file; per-tenant dedup)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.file_versions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id          UUID NOT NULL REFERENCES public.files(id) ON DELETE CASCADE,
  tenant_id        UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  version_number   INTEGER NOT NULL CHECK (version_number >= 1),
  storage_path     TEXT NOT NULL,
  content_hash     TEXT NOT NULL,
  size_bytes       BIGINT NOT NULL CHECK (size_bytes >= 0),
  mime_type        TEXT NOT NULL,
  uploaded_by      UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  is_deduplicated  BOOLEAN NOT NULL DEFAULT false,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (file_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_file_versions_file_id ON public.file_versions(file_id, version_number DESC);
CREATE INDEX IF NOT EXISTS idx_file_versions_tenant_id ON public.file_versions(tenant_id);
CREATE INDEX IF NOT EXISTS idx_file_versions_tenant_storage ON public.file_versions(tenant_id, storage_path);
CREATE INDEX IF NOT EXISTS idx_file_versions_tenant_hash ON public.file_versions(tenant_id, content_hash);

-- Add circular FK from files.current_version_id -> file_versions.id
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_files_current_version'
  ) THEN
    ALTER TABLE public.files
      ADD CONSTRAINT fk_files_current_version
      FOREIGN KEY (current_version_id)
      REFERENCES public.file_versions(id)
      ON DELETE SET NULL;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 7. share_links (10-minute expiring unpredictable tokens)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.share_links (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  file_id         UUID NOT NULL REFERENCES public.files(id) ON DELETE CASCADE,
  version_id      UUID NOT NULL REFERENCES public.file_versions(id) ON DELETE CASCADE,
  token           TEXT NOT NULL UNIQUE,
  created_by      UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  expires_at      TIMESTAMPTZ NOT NULL,
  revoked_at      TIMESTAMPTZ NULL,
  download_count  INTEGER NOT NULL DEFAULT 0 CHECK (download_count >= 0),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_share_links_token ON public.share_links(token);
CREATE INDEX IF NOT EXISTS idx_share_links_tenant_id ON public.share_links(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_share_links_file_id ON public.share_links(file_id);

-- ----------------------------------------------------------------------------
-- 8. activity_logs (immutable per-tenant audit trail)
--    file_id is NOT a cascading FK so 'delete' logs survive file deletion!
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id     UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  action      TEXT NOT NULL CHECK (action IN (
                'upload',
                'download',
                'share',
                'restore',
                'delete',
                'revoke_share',
                'member_joined',
                'member_removed'
              )),
  file_id     UUID NULL,
  file_name   TEXT NULL,
  details     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_tenant_time ON public.activity_logs(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_action ON public.activity_logs(tenant_id, action);

-- ----------------------------------------------------------------------------
-- 9. usage_snapshots (Bonus: tenant storage usage chart over time)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.usage_snapshots (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  used_bytes     BIGINT NOT NULL CHECK (used_bytes >= 0),
  logical_bytes  BIGINT NOT NULL CHECK (logical_bytes >= 0),
  file_count     INTEGER NOT NULL CHECK (file_count >= 0),
  version_count  INTEGER NOT NULL CHECK (version_count >= 0),
  recorded_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usage_snapshots_tenant_time ON public.usage_snapshots(tenant_id, recorded_at ASC);

-- ----------------------------------------------------------------------------
-- Helper trigger to keep tenants.updated_at and files.updated_at fresh
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tenants_updated_at ON public.tenants;
CREATE TRIGGER trg_tenants_updated_at
  BEFORE UPDATE ON public.tenants
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_files_updated_at ON public.files;
CREATE TRIGGER trg_files_updated_at
  BEFORE UPDATE ON public.files
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
