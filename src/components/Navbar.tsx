import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { Link, useRouter } from '../lib/router';
import { useAuth } from '../lib/authContext';
import { OFFICIAL_LOGO_PATH } from '../types/tipstars';

const NAV_LINKS = [
  { label: 'Home', to: '/' },
  { label: 'Discover', to: '/discover' },
  { label: 'Projects', to: '/projects' },
  { label: 'How It Works', to: '/how-it-works' },
  { label: 'About', to: '/about' },
];

export function Navbar() {
  const { pathname } = useRouter();
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isActive = (to: string) => {
    if (to === '/') return pathname === '/';
    return pathname === to || pathname.startsWith(`${to}/`);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 py-3 sm:px-6">
        {/* Zone 1: Official TIPSTARS logo + wordmark */}
        <Link
          to="/"
          className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4CA60E]"
          aria-label="TIPSTARS Home"
        >
          <img
            src={OFFICIAL_LOGO_PATH}
            alt="TIPSTARS official logo"
            referrerPolicy="no-referrer"
            className="h-9 w-9 rounded-lg border border-slate-200 object-cover"
          />
          <span className="font-display text-xl font-bold tracking-tight text-[#0B1D33]">
            TIPST<span className="text-[#3E8B09]">A</span>RS
          </span>
        </Link>

        {/* Zone 2: Concise single-line navigation links */}
        <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-7">
          {NAV_LINKS.map((item) => {
            const active = isActive(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active ? 'text-[#0B1D33]' : 'text-slate-600 hover:text-[#0B1D33]'
                }`}
              >
                {item.label}
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 -bottom-0.5 h-0.5 rounded-full transition-opacity ${
                    active ? 'bg-[#4CA60E] opacity-100' : 'opacity-0'
                  }`}
                />
              </Link>
            );
          })}
        </nav>

        {/* Zone 3: Auth & Primary Action */}
        <div className="hidden lg:flex items-center gap-4 shrink-0">
          {user ? (
            <>
              <Link
                to="/dashboard"
                className={`text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isActive('/dashboard') ? 'text-[#3E8B09]' : 'text-slate-700 hover:text-[#0B1D33]'
                }`}
              >
                Dashboard
              </Link>
              {user.accountType === 'creator' ? (
                <Link
                  to="/studio"
                  className="text-sm font-medium text-slate-700 hover:text-[#0B1D33] transition-colors whitespace-nowrap shrink-0"
                >
                  Studio
                </Link>
              ) : user.accountType === 'supporter' ? (
                <Link
                  to="/creator-onboarding"
                  className="text-sm font-medium text-slate-700 hover:text-[#0B1D33] transition-colors whitespace-nowrap shrink-0"
                >
                  Become Creator
                </Link>
              ) : user.accountType === 'administrator' ? (
                <Link
                  to="/admin"
                  className="text-sm font-semibold text-[#3E8B09] hover:text-[#327307] transition-colors whitespace-nowrap shrink-0"
                >
                  Admin Portal
                </Link>
              ) : null}
              <Link
                to="/settings"
                className="text-sm font-medium text-slate-700 hover:text-[#0B1D33] transition-colors whitespace-nowrap shrink-0"
              >
                Settings
              </Link>
              <Link
                to={user.accountType === 'creator' ? `/@${user.username}` : '/workspace'}
                className="inline-flex items-center justify-center rounded-lg bg-[#0B1D33] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#132C4A] whitespace-nowrap shrink-0"
              >
                @{user.username}
              </Link>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isActive('/login') ? 'text-[#0B1D33]' : 'text-slate-700 hover:text-[#0B1D33]'
                }`}
              >
                Login
              </Link>
              <Link
                to="/join"
                className="inline-flex items-center justify-center rounded-lg bg-[#0B1D33] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#132C4A] whitespace-nowrap shrink-0"
              >
                Join TIPSTARS
              </Link>
            </>
          )}
        </div>

        {/* Mobile menu button */}
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-expanded={mobileOpen}
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 text-[#0B1D33] hover:bg-slate-50 lg:hidden cursor-pointer"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-4 lg:hidden">
          <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
            {NAV_LINKS.map((item) => {
              const active = isActive(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileOpen(false)}
                  className={`flex min-h-11 items-center rounded-lg px-3 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-slate-100 text-[#0B1D33]'
                      : 'text-slate-700 hover:bg-slate-50 hover:text-[#0B1D33]'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
            <div className="my-2 border-t border-slate-200" />
            {user ? (
              <div className="flex flex-col gap-2 pt-1">
                {user.accountType === 'creator' && (
                  <>
                    <Link
                      to="/studio"
                      onClick={() => setMobileOpen(false)}
                      className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-[#0B1D33] hover:bg-slate-50"
                    >
                      Creator Studio
                    </Link>
                    <Link
                      to={`/@${user.username}`}
                      onClick={() => setMobileOpen(false)}
                      className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-[#0B1D33] hover:bg-slate-50"
                    >
                      Public Creator Page (@{user.username})
                    </Link>
                  </>
                )}
                {user.accountType === 'administrator' && (
                  <Link
                    to="/admin"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-[#3E8B09] hover:bg-slate-50"
                  >
                    Admin Portal
                  </Link>
                )}
                {user.accountType === 'supporter' && (
                  <Link
                    to="/creator-onboarding"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-[#3E8B09] hover:bg-slate-50"
                  >
                    Become a Creator
                  </Link>
                )}
                <Link
                  to="/dashboard"
                  onClick={() => setMobileOpen(false)}
                  className="flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-[#3E8B09] hover:bg-slate-50"
                >
                  Dashboard
                </Link>
                <Link
                  to="/workspace"
                  onClick={() => setMobileOpen(false)}
                  className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-[#0B1D33] hover:bg-slate-50"
                >
                  Workspace ({user.accountType})
                </Link>
                <Link
                  to="/settings"
                  onClick={() => setMobileOpen(false)}
                  className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-[#0B1D33] hover:bg-slate-50"
                >
                  Account Settings
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    void logout();
                  }}
                  className="flex min-h-11 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-[#0B1D33] cursor-pointer"
                >
                  Sign Out
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2 pt-1">
                <Link
                  to="/login"
                  onClick={() => setMobileOpen(false)}
                  className="flex min-h-11 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-[#0B1D33]"
                >
                  Login
                </Link>
                <Link
                  to="/join"
                  onClick={() => setMobileOpen(false)}
                  className="flex min-h-11 items-center justify-center rounded-lg bg-[#0B1D33] px-4 text-sm font-semibold text-white"
                >
                  Join TIPSTARS
                </Link>
              </div>
            )}
          </nav>
        </div>
      )}
    </header>
  );
}
