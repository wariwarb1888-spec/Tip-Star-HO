import { Link } from '../lib/router';
import { OFFICIAL_LOGO_PATH } from '../types/tipstars';

export function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-slate-200 bg-slate-50 text-[#0B1D33]">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="grid gap-10 md:grid-cols-12">
          <div className="md:col-span-5">
            <Link to="/" className="inline-flex items-center gap-3">
              <img
                src={OFFICIAL_LOGO_PATH}
                alt="TIPSTARS official logo"
                referrerPolicy="no-referrer"
                className="h-11 w-11 rounded-lg border border-slate-200 object-cover"
              />
              <span className="font-display text-xl font-bold tracking-tight text-[#0B1D33]">
                TIPST<span className="text-[#3E8B09]">A</span>RS
              </span>
            </Link>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-slate-600">
              Discover remarkable people, support meaningful work, and help great ideas move forward.
            </p>
          </div>

          <div className="md:col-span-2">
            <h2 className="text-sm font-semibold text-[#0B1D33]">Explore</h2>
            <ul className="mt-3 space-y-2.5 text-sm text-slate-600">
              <li>
                <Link to="/" className="hover:text-[#0B1D33] transition-colors">
                  Home
                </Link>
              </li>
              <li>
                <Link to="/discover" className="hover:text-[#0B1D33] transition-colors">
                  Discover Creators
                </Link>
              </li>
              <li>
                <Link to="/projects" className="hover:text-[#0B1D33] transition-colors">
                  Projects
                </Link>
              </li>
              <li>
                <Link to="/how-it-works" className="hover:text-[#0B1D33] transition-colors">
                  How It Works
                </Link>
              </li>
              <li>
                <Link to="/about" className="hover:text-[#0B1D33] transition-colors">
                  About
                </Link>
              </li>
            </ul>
          </div>

          <div className="md:col-span-2">
            <h2 className="text-sm font-semibold text-[#0B1D33]">Creators</h2>
            <ul className="mt-3 space-y-2.5 text-sm text-slate-600">
              <li>
                <Link to="/join" className="hover:text-[#0B1D33] transition-colors">
                  Join TIPSTARS
                </Link>
              </li>
              <li>
                <Link to="/login" className="hover:text-[#0B1D33] transition-colors">
                  Creator Login
                </Link>
              </li>
              <li>
                <Link to="/legal/guidelines" className="hover:text-[#0B1D33] transition-colors">
                  Creator Guidelines
                </Link>
              </li>
            </ul>
          </div>

          <div className="md:col-span-3">
            <h2 className="text-sm font-semibold text-[#0B1D33]">Legal & Support</h2>
            <ul className="mt-3 space-y-2.5 text-sm text-slate-600">
              <li>
                <Link to="/support" className="hover:text-[#0B1D33] transition-colors">
                  Support & Contact
                </Link>
              </li>
              <li>
                <Link to="/legal/terms" className="hover:text-[#0B1D33] transition-colors">
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link to="/legal/privacy" className="hover:text-[#0B1D33] transition-colors">
                  Privacy Policy
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-slate-200 pt-6 text-xs text-slate-500 sm:flex-row sm:items-center">
          <p>&copy; {year} TIPSTARS. All rights reserved.</p>
          <p>Turning ideas into powerful digital solutions.</p>
        </div>
      </div>
    </footer>
  );
}
