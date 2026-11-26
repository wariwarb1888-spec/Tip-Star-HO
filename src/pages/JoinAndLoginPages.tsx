import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react';
import { Link, useRouter } from '../lib/router';
import { applyPageSeo } from '../lib/seo';
import { useAuth } from '../lib/authContext';
import { useCategories } from '../lib/categories';
import type {
  AccountType,
  AuthenticatedUser,
  CategoryId,
} from '../types/tipstars';

const ACCOUNT_TYPE_OPTIONS: { value: AccountType; label: string; description: string }[] = [
  {
    value: 'supporter',
    label: 'Supporter',
    description: 'Discover creators, follow project updates, and support meaningful builds.',
  },
  {
    value: 'creator',
    label: 'Creator',
    description: 'Publish your portfolio and projects, and share a public support link.',
  },
  {
    value: 'organisation',
    label: 'Organisation',
    description: 'Manage an isolated organisation workspace and authorised team members.',
  },
];

export function JoinPage() {
  const { navigate } = useRouter();
  const { setSession, signInGoogle } = useAuth();
  const { categories } = useCategories();

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [country, setCountry] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('creator');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);

  // Creator-specific optional fields
  const [category, setCategory] = useState<CategoryId>('technology');
  const [location, setLocation] = useState('');
  const [bio, setBio] = useState('');
  const [website, setWebsite] = useState('');
  const [github, setGithub] = useState('');
  const [initialProjectTitle, setInitialProjectTitle] = useState('');
  const [initialProjectDesc, setInitialProjectDesc] = useState('');

  // Organisation-specific optional field
  const [organisationName, setOrganisationName] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verificationToken, setVerificationToken] = useState<string | null>(null);
  const [googleMfaChallengeToken, setGoogleMfaChallengeToken] = useState<string | null>(null);
  const [googleMfaCode, setGoogleMfaCode] = useState('');

  useEffect(() => {
    applyPageSeo({
      title: 'Join TIPSTARS – Create Your Account',
      description:
        'Register as a Supporter, Creator, or Organisation on TIPSTARS with verified security and account controls.',
      path: '/join',
    });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          username,
          email,
          password,
          country,
          accountType,
          acceptTerms,
          acceptPrivacy,
          category,
          location: location.trim() || undefined,
          bio: bio.trim() || undefined,
          socialLinks: {
            website: website.trim() || undefined,
            github: github.trim() || undefined,
          },
          initialProject:
            initialProjectTitle.trim() && initialProjectDesc.trim()
              ? { title: initialProjectTitle.trim(), description: initialProjectDesc.trim() }
              : undefined,
          organisationName: organisationName.trim() || undefined,
        }),
      });

      const data = (await res.json()) as {
        token?: string;
        user?: AuthenticatedUser;
        verificationPreviewToken?: string;
        error?: string;
      };

      if (!res.ok || !data.token || !data.user) {
        setError(data.error || 'Could not complete registration.');
      } else {
        await setSession(data.token, data.user);
        if (data.verificationPreviewToken) {
          setVerificationToken(data.verificationPreviewToken);
        } else if (data.user.accountType === 'creator') {
          navigate(`/@${data.user.username}`);
        } else {
          navigate('/settings');
        }
      }
    } catch {
      setError('Unable to reach the server. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleJoin = async () => {
    setError(null);
    setGoogleBusy(true);
    const result = await signInGoogle(accountType);
    setGoogleBusy(false);
    if (!result.ok) {
      setError(result.error || 'Google Sign-In failed.');
    } else if (result.mfaRequired && result.mfaChallengeToken) {
      setGoogleMfaChallengeToken(result.mfaChallengeToken);
    } else {
      navigate('/settings');
    }
  };

  const handleGoogleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!googleMfaChallengeToken) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/mfa/verify-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mfaChallengeToken: googleMfaChallengeToken, code: googleMfaCode }),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: AuthenticatedUser;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        setError(data.error || 'Invalid verification code.');
      } else {
        await setSession(data.token, data.user);
        navigate('/settings');
      }
    } catch {
      setError('Network error while verifying code.');
    } finally {
      setSubmitting(false);
    }
  };

  if (verificationToken) {
    return (
      <div className="bg-white py-16">
        <div className="mx-auto max-w-xl px-4 sm:px-6">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-8">
            <div className="flex items-center gap-2 text-[#3E8B09]">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              <span className="text-sm font-semibold">Account Created</span>
            </div>
            <h1 className="mt-2 font-display text-2xl font-bold text-[#0B1D33]">
              Verify Your Email Address
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Your account is active. Please verify your email address using the verification token
              below to unlock verified account actions.
            </p>
            <div className="mt-4 rounded-lg border border-slate-200 bg-white p-3 font-mono text-xs break-all text-[#0B1D33]">
              {verificationToken}
            </div>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                to={`/verify-email?token=${encodeURIComponent(verificationToken)}`}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#3E8B09] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#327307]"
              >
                Verify Email Now
              </Link>
              <Link
                to="/settings"
                className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-[#0B1D33] hover:bg-slate-50"
              >
                Continue to Account Settings
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (googleMfaChallengeToken) {
    return (
      <div className="bg-white py-16">
        <div className="mx-auto max-w-md px-4 sm:px-6">
          <form
            onSubmit={handleGoogleMfaSubmit}
            className="space-y-5 rounded-2xl border border-slate-200 bg-slate-50/70 p-6 sm:p-8"
          >
            <div className="flex items-center gap-2 text-[#0B1D33]">
              <ShieldCheck className="h-5 w-5 text-[#3E8B09]" aria-hidden="true" />
              <h1 className="text-lg font-bold">Two-Factor Verification</h1>
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              Your existing TIPSTARS account has two-factor authentication enabled. Enter the 6-digit
              code from your authenticator app or a backup recovery code to finish signing in.
            </p>
            {error && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {error}
              </div>
            )}
            <input
              type="text"
              required
              aria-label="MFA verification code"
              value={googleMfaCode}
              onChange={(e) => setGoogleMfaCode(e.target.value)}
              placeholder="6-digit code or backup code"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm text-[#0B1D33]"
            />
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setGoogleMfaChallengeToken(null);
                  setGoogleMfaCode('');
                  setError(null);
                }}
                className="text-xs font-medium text-slate-600 hover:underline cursor-pointer"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-[#0B1D33] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
              >
                {submitting ? 'Verifying...' : 'Verify & Sign In'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white py-12 sm:py-16">
      <div className="mx-auto max-w-3xl px-4 sm:px-6">
        <p className="text-sm font-medium text-[#3E8B09]">Account Registration</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#0B1D33] sm:text-4xl">
          Join TIPSTARS
        </h1>
        <p className="mt-3 text-base text-slate-600">
          Choose your account type, reserve a unique username, and manage your public or private
          workspace securely.
        </p>

        <div className="mt-6">
          <button
            type="button"
            onClick={handleGoogleJoin}
            disabled={googleBusy}
            className="inline-flex min-h-11 items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-[#0B1D33] transition-colors hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
          >
            {googleBusy ? 'Connecting Google...' : 'Continue with Google (Optional)'}
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="mt-6 space-y-6 rounded-2xl border border-slate-200 bg-slate-50/60 p-6 sm:p-8"
        >
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          {/* Account Type Selection */}
          <div>
            <span className="block text-xs font-semibold text-[#0B1D33]">Account Type *</span>
            <div className="mt-2 grid gap-3 sm:grid-cols-3">
              {ACCOUNT_TYPE_OPTIONS.map((opt) => {
                const selected = accountType === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setAccountType(opt.value)}
                    className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#0B1D33] bg-white ring-1 ring-[#0B1D33]'
                        : 'border-slate-200 bg-white/70 hover:border-slate-300'
                    }`}
                  >
                    <p className="text-sm font-semibold text-[#0B1D33]">{opt.label}</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">{opt.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="join-full-name" className="block text-xs font-semibold text-[#0B1D33]">
                Full Name *
              </label>
              <input
                id="join-full-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your full name"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33] focus:border-[#4CA60E] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="join-username" className="block text-xs font-semibold text-[#0B1D33]">
                Unique Username *
              </label>
              <input
                id="join-username"
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="yourhandle"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm text-[#0B1D33] focus:border-[#4CA60E] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="join-email" className="block text-xs font-semibold text-[#0B1D33]">
                Email Address *
              </label>
              <input
                id="join-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33] focus:border-[#4CA60E] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="join-country" className="block text-xs font-semibold text-[#0B1D33]">
                Country *
              </label>
              <input
                id="join-country"
                type="text"
                required
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="e.g. United Kingdom"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33] focus:border-[#4CA60E] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="join-password" className="block text-xs font-semibold text-[#0B1D33]">
              Password * (minimum 8 characters)
            </label>
            <input
              id="join-password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Create a strong password"
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33] focus:border-[#4CA60E] focus:outline-none"
            />
          </div>

          {accountType === 'organisation' && (
            <div className="border-t border-slate-200 pt-5">
              <label htmlFor="join-org-name" className="block text-xs font-semibold text-[#0B1D33]">
                Organisation Name
              </label>
              <input
                id="join-org-name"
                type="text"
                value={organisationName}
                onChange={(e) => setOrganisationName(e.target.value)}
                placeholder="e.g. Open Craft Collective"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33]"
              />
            </div>
          )}

          {accountType === 'creator' && (
            <div className="space-y-4 border-t border-slate-200 pt-5">
              <h2 className="text-sm font-semibold text-[#0B1D33]">
                Public Creator Profile (Optional Details)
              </h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="join-category" className="block text-xs font-medium text-slate-700">
                    Category
                  </label>
                  <select
                    id="join-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as CategoryId)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                  >
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="join-location" className="block text-xs font-medium text-slate-700">
                    Public City / Region (voluntary)
                  </label>
                  <input
                    id="join-location"
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="City or region"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="join-bio" className="block text-xs font-medium text-slate-700">
                  Public Biography
                </label>
                <textarea
                  id="join-bio"
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Describe what you build, research, or create..."
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <input
                  type="url"
                  aria-label="Website URL"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="Website URL (optional)"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                />
                <input
                  type="url"
                  aria-label="GitHub URL"
                  value={github}
                  onChange={(e) => setGithub(e.target.value)}
                  placeholder="GitHub URL (optional)"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                />
              </div>

              <div className="space-y-2 pt-1">
                <p className="text-xs font-medium text-slate-700">
                  Publish First Project (optional)
                </p>
                <input
                  type="text"
                  aria-label="Initial project title"
                  value={initialProjectTitle}
                  onChange={(e) => setInitialProjectTitle(e.target.value)}
                  placeholder="Project title"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                />
                <textarea
                  rows={2}
                  aria-label="Initial project description"
                  value={initialProjectDesc}
                  onChange={(e) => setInitialProjectDesc(e.target.value)}
                  placeholder="Project description (15+ chars if adding a project)"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                />
              </div>
            </div>
          )}

          {/* Legal Consent Checkboxes */}
          <div className="space-y-3 border-t border-slate-200 pt-5 text-xs text-slate-700">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={acceptTerms}
                onChange={(e) => setAcceptTerms(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#3E8B09]"
              />
              <span>
                I accept the TIPSTARS{' '}
                <Link to="/legal/terms" className="font-semibold text-[#0B1D33] underline">
                  Terms of Service
                </Link>
                . *
              </span>
            </label>
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={acceptPrivacy}
                onChange={(e) => setAcceptPrivacy(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#3E8B09]"
              />
              <span>
                I accept the TIPSTARS{' '}
                <Link to="/legal/privacy" className="font-semibold text-[#0B1D33] underline">
                  Privacy Policy
                </Link>
                . *
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-5">
            <p className="text-xs text-slate-600">
              Already registered?{' '}
              <Link to="/login" className="font-semibold text-[#0B1D33] hover:underline">
                Login here
              </Link>
            </p>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#0B1D33] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#132C4A] disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Creating Account...' : 'Create Account'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function LoginPage() {
  const { navigate } = useRouter();
  const { setSession, signInGoogle } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [mfaChallengeToken, setMfaChallengeToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [adminBootstrapNeeded, setAdminBootstrapNeeded] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    applyPageSeo({
      title: 'Login – TIPSTARS',
      description: 'Sign in securely to your TIPSTARS account.',
      path: '/login',
    });

    fetch('/api/auth/admin-bootstrap-status')
      .then((res) => res.json())
      .then((data: { adminExists?: boolean }) => {
        setAdminBootstrapNeeded(data.adminExists === false);
      })
      .catch(() => {});
  }, []);

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: AuthenticatedUser;
        mfaRequired?: boolean;
        mfaChallengeToken?: string;
        error?: string;
      };

      if (!res.ok) {
        setError(data.error || 'Invalid credentials.');
      } else if (data.mfaRequired && data.mfaChallengeToken) {
        setMfaChallengeToken(data.mfaChallengeToken);
      } else if (data.token && data.user) {
        await setSession(data.token, data.user);
        if (data.user.accountType === 'creator') {
          navigate(`/@${data.user.username}`);
        } else {
          navigate('/settings');
        }
      }
    } catch {
      setError('Unable to reach the server. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaChallengeToken) return;
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/auth/mfa/verify-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mfaChallengeToken, code: mfaCode }),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: AuthenticatedUser;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        setError(data.error || 'Invalid verification code.');
      } else {
        await setSession(data.token, data.user);
        navigate('/settings');
      }
    } catch {
      setError('Network error while verifying code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setGoogleBusy(true);
    const result = await signInGoogle('supporter');
    setGoogleBusy(false);
    if (!result.ok) {
      setError(result.error || 'Google Sign-In failed.');
    } else if (result.mfaRequired && result.mfaChallengeToken) {
      setMfaChallengeToken(result.mfaChallengeToken);
    } else {
      navigate('/settings');
    }
  };

  return (
    <div className="bg-white py-16 sm:py-20">
      <div className="mx-auto max-w-md px-4 sm:px-6">
        <h1 className="font-display text-3xl font-bold tracking-tight text-[#0B1D33]">
          Sign In to TIPSTARS
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Access your Supporter, Creator, Organisation, or Administrator account.
        </p>

        {!mfaChallengeToken ? (
          <form
            onSubmit={handlePasswordLogin}
            className="mt-8 space-y-5 rounded-2xl border border-slate-200 bg-slate-50/70 p-6 sm:p-8"
          >
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs leading-relaxed text-red-800"
              >
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={googleBusy}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-[#0B1D33] transition-colors hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
            >
              {googleBusy ? 'Connecting Google...' : 'Continue with Google'}
            </button>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-slate-200" />
              <span className="mx-3 shrink-0 text-xs text-slate-400">or with password</span>
              <div className="flex-grow border-t border-slate-200" />
            </div>

            <div>
              <label htmlFor="login-identifier" className="block text-xs font-semibold text-[#0B1D33]">
                Email or Username
              </label>
              <input
                id="login-identifier"
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="you@example.com or @handle"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33] focus:border-[#4CA60E] focus:outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="login-password" className="block text-xs font-semibold text-[#0B1D33]">
                  Password
                </label>
                <Link to="/reset-password" className="text-xs font-medium text-[#3E8B09] hover:underline">
                  Forgot password?
                </Link>
              </div>
              <input
                id="login-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33] focus:border-[#4CA60E] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-[#0B1D33] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#132C4A] disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Signing in...' : 'Sign In'}
            </button>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 text-xs text-slate-600">
              <Link to="/join" className="font-semibold text-[#3E8B09] hover:underline">
                Create an account
              </Link>
              <Link to="/recover" className="hover:underline">
                Account recovery
              </Link>
            </div>
          </form>
        ) : (
          <form
            onSubmit={handleMfaSubmit}
            className="mt-8 space-y-5 rounded-2xl border border-slate-200 bg-slate-50/70 p-6 sm:p-8"
          >
            <div className="flex items-center gap-2 text-[#0B1D33]">
              <ShieldCheck className="h-5 w-5 text-[#3E8B09]" aria-hidden="true" />
              <h2 className="text-base font-bold">Two-Factor Verification</h2>
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              Enter the 6-digit code from your authenticator app or a single-use backup recovery code.
            </p>
            {error && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {error}
              </div>
            )}
            <input
              type="text"
              required
              aria-label="MFA verification code"
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value)}
              placeholder="6-digit code or backup code"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm text-[#0B1D33]"
            />
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setMfaChallengeToken(null);
                  setMfaCode('');
                  setError(null);
                }}
                className="text-xs font-medium text-slate-600 hover:underline cursor-pointer"
              >
                Back to login
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-[#0B1D33] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
              >
                {submitting ? 'Verifying...' : 'Verify & Sign In'}
              </button>
            </div>
          </form>
        )}

        {adminBootstrapNeeded && (
          <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
            Initial setup: No administrator account has been claimed yet.{' '}
            <Link to="/admin-setup" className="font-semibold text-[#0B1D33] underline">
              Claim Administrator Account
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
