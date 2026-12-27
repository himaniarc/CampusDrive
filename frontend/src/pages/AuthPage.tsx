import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Cloud,
  KeyRound,
  Lock,
  ShieldCheck,
  Sparkles,
  History,
  Link2,
} from 'lucide-react';
import { SYSTEM_CONFIG } from '../../../src/config/systemConfig';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';

export function AuthPage({ forceTenantSetup = false }: { forceTenantSetup?: boolean }) {
  const { login, signup, setupTenant, logout, user } = useAuth();
  const toast = useToast();

  const [tab, setTab] = useState<'login' | 'signup'>('login');
  const [mode, setMode] = useState<'create_tenant' | 'join_tenant'>('create_tenant');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [tenantName, setTenantName] = useState('');
  const [tenantDescription, setTenantDescription] = useState('');
  const [inviteCode, setInviteCode] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (forceTenantSetup) {
        if (mode === 'create_tenant') {
          await setupTenant({
            mode: 'create_tenant',
            tenant_name: tenantName.trim(),
            tenant_description: tenantDescription.trim() || undefined,
          });
          toast.success('Workspace created', `You are now the owner of ${tenantName}.`);
        } else {
          await setupTenant({
            mode: 'join_tenant',
            invite_code: inviteCode.trim().toUpperCase(),
          });
          toast.success('Joined workspace successfully');
        }
        return;
      }

      if (tab === 'login') {
        await login(email.trim(), password);
        toast.success('Welcome back');
      } else {
        const res = await signup({
          email: email.trim(),
          password,
          full_name: fullName.trim(),
          mode,
          ...(mode === 'create_tenant'
            ? {
                tenant_name: tenantName.trim(),
                tenant_description: tenantDescription.trim() || undefined,
              }
            : { invite_code: inviteCode.trim().toUpperCase() }),
        });

        if (res.initial_invite_code) {
          toast.success(
            'Tenant created!',
            `Starter invite code: ${res.initial_invite_code} (also visible in Team & Invites).`
          );
        } else {
          toast.success('Account created', 'Welcome to CampusDrive.');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 lg:grid lg:grid-cols-12">
      {/* Left Brand Panel */}
      <div className="hidden lg:col-span-5 lg:flex lg:flex-col lg:justify-between bg-slate-900 px-10 py-12 text-white relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-32 -right-32 h-96 w-96 rounded-full bg-brand-600/25 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-32 -left-24 h-80 w-80 rounded-full bg-sky-500/20 blur-3xl"
        />

        <div className="relative z-10">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-white shadow-lg">
              <Cloud className="h-5 w-5" />
            </div>
            <div>
              <p className="text-lg font-bold tracking-tight">CampusDrive</p>
              <p className="text-[11px] font-medium text-slate-400">
                ABES Engineering College · Cloud Hackathon 2026
              </p>
            </div>
          </div>

          <h1 className="mt-12 text-3xl font-bold leading-tight tracking-tight text-white">
            Private cloud vaults built for every club and department.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-slate-300 max-w-md">
            Each ABES club gets an isolated workspace backed by real cloud object
            storage, measured quotas, automatic file versioning, and expiring share
            links.
          </p>

          <div className="mt-10 space-y-4">
            {[
              {
                icon: ShieldCheck,
                title: 'Strict multi-tenant isolation',
                desc: 'Backend authorization + PostgreSQL RLS + tenant-scoped object paths.',
              },
              {
                icon: History,
                title: `Automatic versioning (${SYSTEM_CONFIG.MAX_VERSIONS_PER_FILE} max)`,
                desc: 'Restore older revisions anytime with automatic cleanup of older versions.',
              },
              {
                icon: Link2,
                title: `${SYSTEM_CONFIG.SHARE_LINK_EXPIRY_MINUTES}-minute expiring share links`,
                desc: 'Cryptographic tokens return HTTP 410 immediately upon expiry or revocation.',
              },
              {
                icon: Sparkles,
                title: 'SHA-256 deduplication & quotas',
                desc: `${SYSTEM_CONFIG.TENANT_QUOTA_MB} MB per-tenant quota with exact rejection feedback.`,
              },
            ].map(({ icon: Icon, title, desc }) => (
              <div key={title} className="flex items-start gap-3.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-sky-300">
                  <Icon className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-white">{title}</p>
                  <p className="text-xs text-slate-400">{desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 border-t border-white/10 pt-5 text-xs text-slate-400">
          Problem 3 · Allowed types: {SYSTEM_CONFIG.ALLOWED_FILE_TYPES_DISPLAY.join(', ')} ·
          Stateless PaaS + Supabase Storage
        </div>
      </div>

      {/* Right Auth Form Panel */}
      <div className="flex flex-1 flex-col items-center justify-center px-4 py-10 sm:px-8 lg:col-span-7">
        {/* Mobile Logo */}
        <div className="mb-8 flex items-center gap-2.5 lg:hidden">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white">
            <Cloud className="h-5 w-5" />
          </div>
          <div>
            <span className="text-lg font-bold tracking-tight text-slate-900">
              CampusDrive
            </span>
            <p className="text-[10px] font-medium text-slate-500">
              ABES Cloud Hackathon 2026
            </p>
          </div>
        </div>

        <div className="w-full max-w-md">
          <div className="card p-6 sm:p-8">
            {forceTenantSetup ? (
              <div className="mb-6">
                <h2 className="text-xl font-bold text-slate-900">
                  Finish workspace setup
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Signed in as <strong>{user?.email}</strong>. Create a new tenant
                  or join one using an invite code.
                </p>
              </div>
            ) : (
              <>
                <div className="mb-6">
                  <h2 className="text-xl font-bold text-slate-900">
                    {tab === 'login' ? 'Sign in to your vault' : 'Create your account'}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    {tab === 'login'
                      ? 'Access your club or department’s private files.'
                      : 'Start a new club vault or join your team with an invite code.'}
                  </p>
                </div>

                {/* Tabs */}
                <div className="mb-6 grid grid-cols-2 rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setTab('login');
                      setError(null);
                    }}
                    className={`rounded-md py-2 text-xs font-semibold transition ${
                      tab === 'login'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('signup');
                      setError(null);
                    }}
                    className={`rounded-md py-2 text-xs font-semibold transition ${
                      tab === 'signup'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    Create Account
                  </button>
                </div>
              </>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {!forceTenantSetup && tab === 'signup' && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Aarav Sharma"
                    className="input-field"
                    autoComplete="name"
                  />
                </div>
              )}

              {!forceTenantSetup && (
                <>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      Email Address
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@abes.ac.in"
                      className="input-field"
                      autoComplete="email"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={tab === 'signup' ? 8 : 1}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        tab === 'signup' ? 'At least 8 characters' : 'Enter your password'
                      }
                      className="input-field"
                      autoComplete={
                        tab === 'login' ? 'current-password' : 'new-password'
                      }
                    />
                  </div>
                </>
              )}

              {(forceTenantSetup || tab === 'signup') && (
                <div className="pt-2 space-y-4 border-t border-slate-100">
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setMode('create_tenant')}
                      className={`flex flex-col items-start rounded-xl border p-3 text-left transition ${
                        mode === 'create_tenant'
                          ? 'border-brand-500 bg-brand-50/60 ring-1 ring-brand-500/30'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <Building2
                        className={`h-4 w-4 ${
                          mode === 'create_tenant'
                            ? 'text-brand-600'
                            : 'text-slate-400'
                        }`}
                      />
                      <span className="mt-2 text-xs font-semibold text-slate-900">
                        Create Tenant
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Become Owner
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMode('join_tenant')}
                      className={`flex flex-col items-start rounded-xl border p-3 text-left transition ${
                        mode === 'join_tenant'
                          ? 'border-brand-500 bg-brand-50/60 ring-1 ring-brand-500/30'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <KeyRound
                        className={`h-4 w-4 ${
                          mode === 'join_tenant'
                            ? 'text-brand-600'
                            : 'text-slate-400'
                        }`}
                      />
                      <span className="mt-2 text-xs font-semibold text-slate-900">
                        Join with Code
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Join as Member
                      </span>
                    </button>
                  </div>

                  {mode === 'create_tenant' ? (
                    <>
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-slate-700">
                          Club / Department Name
                        </label>
                        <input
                          type="text"
                          required
                          minLength={2}
                          value={tenantName}
                          onChange={(e) => setTenantName(e.target.value)}
                          placeholder="e.g. GDG ABES or CSE Department"
                          className="input-field"
                        />
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-slate-700">
                          Description <span className="text-slate-400">(optional)</span>
                        </label>
                        <input
                          type="text"
                          value={tenantDescription}
                          onChange={(e) => setTenantDescription(e.target.value)}
                          placeholder="Event decks, posters, notices..."
                          className="input-field"
                        />
                      </div>
                    </>
                  ) : (
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-slate-700">
                        Tenant Invite Code
                      </label>
                      <input
                        type="text"
                        required
                        minLength={4}
                        value={inviteCode}
                        onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                        placeholder="e.g. A7K9M2PQ"
                        className="input-field font-mono tracking-widest uppercase"
                      />
                      <p className="mt-1 text-[11px] text-slate-500">
                        Ask your club/department Owner for an active invite code.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="btn-primary w-full py-2.5"
              >
                <span>
                  {submitting
                    ? 'Please wait...'
                    : forceTenantSetup
                    ? mode === 'create_tenant'
                      ? 'Create Workspace'
                      : 'Join Workspace'
                    : tab === 'login'
                    ? 'Sign In'
                    : mode === 'create_tenant'
                    ? 'Create Account & Tenant'
                    : 'Create Account & Join'}
                </span>
                {!submitting && <ArrowRight className="h-4 w-4" />}
              </button>
            </form>

            {forceTenantSetup && (
              <button
                type="button"
                onClick={logout}
                className="mt-4 w-full text-center text-xs text-slate-500 hover:text-slate-800"
              >
                Sign out and use another account
              </button>
            )}
          </div>

          <p className="mt-5 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
            <Lock className="h-3.5 w-3.5 text-slate-400" />
            End-to-end tenant isolation · Supabase Auth & Private Object Storage
          </p>
        </div>
      </div>
    </div>
  );
}
