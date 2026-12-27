-- ============================================================================
-- CampusDrive — Migration 002: Row Level Security (RLS) & Private Storage
-- ABES Cloud Hackathon 2026 | Problem 3
--
-- Defense-in-depth:
--   1. The Express backend enforces strict auth + tenant_id authorization on
--      every protected REST endpoint using the server-only service-role key.
--   2. These RLS policies ensure that even direct Supabase client requests
--      with a user JWT can NEVER access another tenant's rows or objects.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Helper functions (SECURITY DEFINER avoids infinite RLS recursion on
-- tenant_members self-queries)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_tenant_member(target_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_members tm
    WHERE tm.tenant_id = target_tenant_id
      AND tm.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_tenant_owner(target_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_members tm
    WHERE tm.tenant_id = target_tenant_id
      AND tm.user_id = auth.uid()
      AND tm.role = 'owner'
  );
$$;

-- Enable RLS on ALL application tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invite_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.file_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.share_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_snapshots ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- profiles policies
-- Users can see their own profile and profiles of fellow members in their tenant
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "profiles_select_own_or_same_tenant" ON public.profiles;
CREATE POLICY "profiles_select_own_or_same_tenant"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (
    id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.tenant_members my_tm
      JOIN public.tenant_members other_tm ON my_tm.tenant_id = other_tm.tenant_id
      WHERE my_tm.user_id = auth.uid()
        AND other_tm.user_id = profiles.id
    )
  );

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- ----------------------------------------------------------------------------
-- tenants policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "tenants_select_member" ON public.tenants;
CREATE POLICY "tenants_select_member"
  ON public.tenants FOR SELECT
  TO authenticated
  USING (public.is_tenant_member(id));

DROP POLICY IF EXISTS "tenants_insert_owner" ON public.tenants;
CREATE POLICY "tenants_insert_owner"
  ON public.tenants FOR INSERT
  TO authenticated
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "tenants_update_owner" ON public.tenants;
CREATE POLICY "tenants_update_owner"
  ON public.tenants FOR UPDATE
  TO authenticated
  USING (public.is_tenant_owner(id))
  WITH CHECK (public.is_tenant_owner(id));

-- ----------------------------------------------------------------------------
-- tenant_members policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "tenant_members_select_same_tenant" ON public.tenant_members;
CREATE POLICY "tenant_members_select_same_tenant"
  ON public.tenant_members FOR SELECT
  TO authenticated
  USING (public.is_tenant_member(tenant_id));

DROP POLICY IF EXISTS "tenant_members_insert_owner_only" ON public.tenant_members;
CREATE POLICY "tenant_members_insert_owner_only"
  ON public.tenant_members FOR INSERT
  TO authenticated
  WITH CHECK (public.is_tenant_owner(tenant_id));

DROP POLICY IF EXISTS "tenant_members_update_owner_only" ON public.tenant_members;
CREATE POLICY "tenant_members_update_owner_only"
  ON public.tenant_members FOR UPDATE
  TO authenticated
  USING (public.is_tenant_owner(tenant_id))
  WITH CHECK (public.is_tenant_owner(tenant_id));

DROP POLICY IF EXISTS "tenant_members_delete_owner_or_self" ON public.tenant_members;
CREATE POLICY "tenant_members_delete_owner_or_self"
  ON public.tenant_members FOR DELETE
  TO authenticated
  USING (public.is_tenant_owner(tenant_id) OR user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- invite_codes policies (only owners can view/manage invite codes)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "invite_codes_select_owner" ON public.invite_codes;
CREATE POLICY "invite_codes_select_owner"
  ON public.invite_codes FOR SELECT
  TO authenticated
  USING (public.is_tenant_owner(tenant_id));

DROP POLICY IF EXISTS "invite_codes_insert_owner" ON public.invite_codes;
CREATE POLICY "invite_codes_insert_owner"
  ON public.invite_codes FOR INSERT
  TO authenticated
  WITH CHECK (public.is_tenant_owner(tenant_id));

DROP POLICY IF EXISTS "invite_codes_update_owner" ON public.invite_codes;
CREATE POLICY "invite_codes_update_owner"
  ON public.invite_codes FOR UPDATE
  TO authenticated
  USING (public.is_tenant_owner(tenant_id))
  WITH CHECK (public.is_tenant_owner(tenant_id));

DROP POLICY IF EXISTS "invite_codes_delete_owner" ON public.invite_codes;
CREATE POLICY "invite_codes_delete_owner"
  ON public.invite_codes FOR DELETE
  TO authenticated
  USING (public.is_tenant_owner(tenant_id));

-- ----------------------------------------------------------------------------
-- files policies (strictly tenant-isolated)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "files_select_tenant_member" ON public.files;
CREATE POLICY "files_select_tenant_member"
  ON public.files FOR SELECT
  TO authenticated
  USING (public.is_tenant_member(tenant_id));

DROP POLICY IF EXISTS "files_insert_tenant_member" ON public.files;
CREATE POLICY "files_insert_tenant_member"
  ON public.files FOR INSERT
  TO authenticated
  WITH CHECK (public.is_tenant_member(tenant_id) AND owner_id = auth.uid());

DROP POLICY IF EXISTS "files_update_tenant_member" ON public.files;
CREATE POLICY "files_update_tenant_member"
  ON public.files FOR UPDATE
  TO authenticated
  USING (public.is_tenant_member(tenant_id))
  WITH CHECK (public.is_tenant_member(tenant_id));

DROP POLICY IF EXISTS "files_delete_tenant_member" ON public.files;
CREATE POLICY "files_delete_tenant_member"
  ON public.files FOR DELETE
  TO authenticated
  USING (public.is_tenant_member(tenant_id));

-- ----------------------------------------------------------------------------
-- file_versions policies (strictly tenant-isolated)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "file_versions_select_tenant_member" ON public.file_versions;
CREATE POLICY "file_versions_select_tenant_member"
  ON public.file_versions FOR SELECT
  TO authenticated
  USING (public.is_tenant_member(tenant_id));

DROP POLICY IF EXISTS "file_versions_insert_tenant_member" ON public.file_versions;
CREATE POLICY "file_versions_insert_tenant_member"
  ON public.file_versions FOR INSERT
  TO authenticated
  WITH CHECK (public.is_tenant_member(tenant_id) AND uploaded_by = auth.uid());

DROP POLICY IF EXISTS "file_versions_delete_tenant_member" ON public.file_versions;
CREATE POLICY "file_versions_delete_tenant_member"
  ON public.file_versions FOR DELETE
  TO authenticated
  USING (public.is_tenant_member(tenant_id));

-- ----------------------------------------------------------------------------
-- share_links policies (tenant members view/create; creator or owner can revoke)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "share_links_select_tenant_member" ON public.share_links;
CREATE POLICY "share_links_select_tenant_member"
  ON public.share_links FOR SELECT
  TO authenticated
  USING (public.is_tenant_member(tenant_id));

DROP POLICY IF EXISTS "share_links_insert_tenant_member" ON public.share_links;
CREATE POLICY "share_links_insert_tenant_member"
  ON public.share_links FOR INSERT
  TO authenticated
  WITH CHECK (public.is_tenant_member(tenant_id) AND created_by = auth.uid());

DROP POLICY IF EXISTS "share_links_update_creator_or_owner" ON public.share_links;
CREATE POLICY "share_links_update_creator_or_owner"
  ON public.share_links FOR UPDATE
  TO authenticated
  USING (
    public.is_tenant_member(tenant_id)
    AND (created_by = auth.uid() OR public.is_tenant_owner(tenant_id))
  )
  WITH CHECK (public.is_tenant_member(tenant_id));

-- ----------------------------------------------------------------------------
-- activity_logs policies (append-only for tenant members, read per tenant)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "activity_logs_select_tenant_member" ON public.activity_logs;
CREATE POLICY "activity_logs_select_tenant_member"
  ON public.activity_logs FOR SELECT
  TO authenticated
  USING (public.is_tenant_member(tenant_id));

DROP POLICY IF EXISTS "activity_logs_insert_tenant_member" ON public.activity_logs;
CREATE POLICY "activity_logs_insert_tenant_member"
  ON public.activity_logs FOR INSERT
  TO authenticated
  WITH CHECK (public.is_tenant_member(tenant_id));

-- ----------------------------------------------------------------------------
-- usage_snapshots policies (strictly tenant-isolated)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "usage_snapshots_select_tenant_member" ON public.usage_snapshots;
CREATE POLICY "usage_snapshots_select_tenant_member"
  ON public.usage_snapshots FOR SELECT
  TO authenticated
  USING (public.is_tenant_member(tenant_id));

DROP POLICY IF EXISTS "usage_snapshots_insert_tenant_member" ON public.usage_snapshots;
CREATE POLICY "usage_snapshots_insert_tenant_member"
  ON public.usage_snapshots FOR INSERT
  TO authenticated
  WITH CHECK (public.is_tenant_member(tenant_id));

-- ----------------------------------------------------------------------------
-- Supabase Storage: PRIVATE bucket 'campusdrive-vault'
-- Object key convention: {tenant_id}/blobs/{sha256_hash}.{ext}
-- Public access is DISABLED (public = false). All reads go through short-lived
-- signed URLs or authenticated backend streams.
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'campusdrive-vault',
  'campusdrive-vault',
  false,
  15728640, -- 15 MB (matches SYSTEM_CONFIG.TENANT_QUOTA_BYTES)
  ARRAY[
    'application/pdf',
    'image/png',
    'image/jpeg',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Storage RLS policies enforcing tenant folder prefix isolation
DROP POLICY IF EXISTS "vault_read_own_tenant" ON storage.objects;
CREATE POLICY "vault_read_own_tenant"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'campusdrive-vault'
    AND EXISTS (
      SELECT 1 FROM public.tenant_members tm
      WHERE tm.user_id = auth.uid()
        AND tm.tenant_id::text = (storage.foldername(name))[1]
    )
  );

DROP POLICY IF EXISTS "vault_insert_own_tenant" ON storage.objects;
CREATE POLICY "vault_insert_own_tenant"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'campusdrive-vault'
    AND EXISTS (
      SELECT 1 FROM public.tenant_members tm
      WHERE tm.user_id = auth.uid()
        AND tm.tenant_id::text = (storage.foldername(name))[1]
    )
  );

DROP POLICY IF EXISTS "vault_delete_own_tenant" ON storage.objects;
CREATE POLICY "vault_delete_own_tenant"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'campusdrive-vault'
    AND EXISTS (
      SELECT 1 FROM public.tenant_members tm
      WHERE tm.user_id = auth.uid()
        AND tm.tenant_id::text = (storage.foldername(name))[1]
    )
  );
