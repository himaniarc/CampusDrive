import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  KeyRound,
  Plus,
  ShieldX,
  Trash2,
  User,
} from 'lucide-react';
import { Layout } from '../components/Layout';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { apiFetch } from '../lib/api';
import { formatDateTime, getInitials } from '../lib/format';
import { InviteCodeRecord, MemberRecord, TenantUsage } from '../types';

export function TeamPage({ usage }: { usage: TenantUsage | null }) {
  const { user, tenant, role } = useAuth();
  const toast = useToast();
  const isOwner = role === 'owner';

  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [invites, setInvites] = useState<InviteCodeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [maxUses, setMaxUses] = useState('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!tenant?.id) return;
    setLoading(true);
    try {
      const mRes = await apiFetch<{ members: MemberRecord[] }>(
        `/api/tenants/${tenant.id}/members`
      );
      setMembers(mRes.members);

      if (isOwner) {
        const iRes = await apiFetch<{ invites: InviteCodeRecord[] }>(
          `/api/tenants/${tenant.id}/invites`
        );
        setInvites(iRes.invites);
      }
    } catch (err) {
      toast.error(
        'Failed to load team details',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoading(false);
    }
  }, [tenant?.id, isOwner, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreateInvite = async () => {
    if (!tenant?.id) return;
    setCreatingInvite(true);
    try {
      const payload = maxUses ? { max_uses: Number(maxUses) } : {};
      const res = await apiFetch<{ invite: InviteCodeRecord }>(
        `/api/tenants/${tenant.id}/invites`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
      toast.success('Invite code generated', `Code: ${res.invite.code}`);
      setMaxUses('');
      load();
    } catch (err) {
      toast.error(
        'Could not create invite code',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    if (!tenant?.id) return;
    try {
      await apiFetch(`/api/tenants/${tenant.id}/invites/${inviteId}`, {
        method: 'DELETE',
      });
      toast.success('Invite code deactivated');
      load();
    } catch (err) {
      toast.error(
        'Failed to revoke invite code',
        err instanceof Error ? err.message : undefined
      );
    }
  };

  const handleRemoveMember = async (member: MemberRecord) => {
    if (!tenant?.id) return;
    if (!window.confirm(`Remove ${member.full_name} from ${tenant.name}?`)) return;
    try {
      await apiFetch(`/api/tenants/${tenant.id}/members/${member.user_id}`, {
        method: 'DELETE',
      });
      toast.success('Member removed', member.full_name);
      load();
    } catch (err) {
      toast.error(
        'Could not remove member',
        err instanceof Error ? err.message : undefined
      );
    }
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode((p) => (p === code ? null : p)), 2000);
    } catch {
      toast.info('Copy invite code', code);
    }
  };

  return (
    <Layout
      usage={usage}
      title="Team & Invites"
      subtitle={`Manage access and invite codes for ${tenant?.name || 'your tenant'}`}
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Members List */}
        <div className="card overflow-hidden lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Tenant Members
              </h2>
              <p className="text-xs text-slate-500">
                {members.length} member{members.length === 1 ? '' : 's'} with access
                to this private vault
              </p>
            </div>
          </div>

          {loading ? (
            <div className="p-5 space-y-3">
              {[1, 2].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-lg bg-slate-100" />
              ))}
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {members.map((m) => (
                <li
                  key={m.id}
                  className="flex items-center justify-between gap-3 px-5 py-3.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">
                      {getInitials(m.full_name)}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">
                        {m.full_name}{' '}
                        {m.user_id === user?.id && (
                          <span className="text-xs font-normal text-slate-400">
                            (you)
                          </span>
                        )}
                      </p>
                      <p className="truncate text-xs text-slate-500">{m.email}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                        m.role === 'owner'
                          ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/70'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {m.role === 'owner' ? (
                        <Crown className="h-3 w-3" />
                      ) : (
                        <User className="h-3 w-3" />
                      )}
                      {m.role}
                    </span>
                    {isOwner && m.user_id !== user?.id && (
                      <button
                        type="button"
                        onClick={() => handleRemoveMember(m)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        title="Remove member"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Invite Codes Panel */}
        <div className="lg:col-span-5 space-y-4">
          <div className="card p-5">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-brand-600" />
              <h2 className="text-sm font-semibold text-slate-900">
                Invite Codes
              </h2>
            </div>

            {!isOwner ? (
              <p className="mt-3 rounded-lg bg-slate-50 p-3.5 text-xs text-slate-600">
                Only the tenant <strong>Owner</strong> can generate or revoke invite
                codes. Ask your club/department owner if you need to add a teammate.
              </p>
            ) : (
              <>
                <p className="mt-1 text-xs text-slate-500">
                  Share an invite code so new members can join{' '}
                  <strong>{tenant?.name}</strong> during signup.
                </p>

                <div className="mt-4 flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={maxUses}
                    onChange={(e) => setMaxUses(e.target.value)}
                    placeholder="Max uses (optional)"
                    className="input-field"
                  />
                  <button
                    type="button"
                    onClick={handleCreateInvite}
                    disabled={creatingInvite}
                    className="btn-primary shrink-0"
                  >
                    <Plus className="h-4 w-4" />
                    Generate
                  </button>
                </div>

                <div className="mt-4 space-y-2.5">
                  {invites.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-400">
                      No invite codes created yet.
                    </p>
                  ) : (
                    invites.map((inv) => {
                      const expired =
                        inv.expires_at &&
                        new Date(inv.expires_at).getTime() <= Date.now();
                      const active = inv.is_active && !expired;
                      return (
                        <div
                          key={inv.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-sm font-semibold tracking-widest text-slate-900">
                                {inv.code}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  active
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-slate-200 text-slate-600'
                                }`}
                              >
                                {active ? 'Active' : expired ? 'Expired' : 'Revoked'}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              Uses: {inv.uses_count}
                              {inv.max_uses ? ` / ${inv.max_uses}` : ' (unlimited)'}
                              {inv.expires_at
                                ? ` · Exp ${formatDateTime(inv.expires_at)}`
                                : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => copyCode(inv.code)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-900"
                              title="Copy code"
                            >
                              {copiedCode === inv.code ? (
                                <Check className="h-4 w-4 text-emerald-600" />
                              ) : (
                                <Copy className="h-4 w-4" />
                              )}
                            </button>
                            {active && (
                              <button
                                type="button"
                                onClick={() => handleRevokeInvite(inv.id)}
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                                title="Deactivate invite code"
                              >
                                <ShieldX className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </Layout>
  );
}
