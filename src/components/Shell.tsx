import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { LogOut, Menu, Moon, Sun, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { greetingNow } from '../lib/greeting';
import GlobalSearch from './GlobalSearch';
import GuidedTour, { hasSeenTour } from './GuidedTour';

export interface NavItem { to: string; label: string; group?: string }

export function Shell({ nav, title }: { nav: NavItem[]; title: string }) {
  const { profile, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const [open, setOpen] = useState(false);
  const [tour, setTour] = useState(() => !hasSeenTour(profile?.role ?? null) && !!profile);
  const who = profile?.role === 'admin' ? 'Head Teacher' : (profile?.displayName || 'there');

  const links = nav.map((n, i) => (
    <div key={n.to}>
    {n.group && n.group !== nav[i - 1]?.group && (
      <p className="mt-3 px-3.5 pb-1 text-xs font-semibold uppercase tracking-wide text-inkMuted">{n.group}</p>
    )}
    <NavLink
      to={n.to}
      data-tour={`nav${n.to.replace(/\//g, '-')}`}
      end={n.to === '/admin' || n.to === '/parent' || n.to === '/teacher' || n.to === '/staff'}
      onClick={() => setOpen(false)}
      className={({ isActive }) =>
        `block rounded-[14px] px-3.5 py-3 text-[0.98rem] font-semibold ${isActive ? 'bg-brand-600 text-white shadow-md dark:bg-[#6d3fd8] dark:text-white' : 'text-ink hover:bg-brand-50'}`
      }
    >
      {n.label}
    </NavLink>
    </div>
  ));

  return (
    <div className="min-h-screen md:flex">
      <a
        href="#main-content"
        className="sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:not-sr-only focus:rounded-lg focus:bg-surface focus:px-4 focus:py-3 focus:font-semibold focus:text-ink"
      >
        Skip to main content
      </a>
      <aside className="hidden md:sticky md:top-0 md:flex md:h-screen md:w-60 md:flex-col md:gap-1 md:overflow-y-auto md:border-r md:border-line md:bg-surface md:p-4">
        <div className="mb-4 flex items-center gap-2">
          <img src="/Treasure Corner Community Crest.svg" alt="Treasure Corner logo" className="h-14 w-auto" />
          <p className="font-serif text-base font-bold text-brand-900">Treasure Corner Schools</p>
        </div>
        <nav aria-label="Main menu" className="flex flex-col gap-1">{links}</nav>
        <p className="mt-auto pt-4 text-xs text-inkMuted">{title}</p>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3 md:flex-none">
            <button
              className="btn-secondary shrink-0 px-2.5 py-1.5 md:hidden"
              aria-label={open ? 'Close menu' : 'Open menu'}
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
            <img src="/Treasure Corner Community Crest.svg" alt="" className="hidden h-10 w-auto shrink-0 sm:block md:hidden" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">{greetingNow()}, {who}</p>
              <p className="truncate text-xs text-inkMuted">{title}</p>
            </div>
          </div>
          <div className="order-last w-full md:order-none md:w-auto md:flex-1 md:max-w-sm"><GlobalSearch /></div>
          <div className="flex shrink-0 items-center gap-2">
            <button className="btn-secondary hidden px-2.5 py-1.5 md:inline-flex" onClick={() => setTour(true)}>Take a tour</button>
            <button className="btn-secondary px-2.5 py-1.5" onClick={toggle} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button className="btn-secondary px-2.5 py-1.5" onClick={() => logout()} aria-label="Sign out">
              <LogOut className="h-4 w-4" aria-hidden /> <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>

        {tour && <GuidedTour role={profile?.role ?? null} onClose={() => setTour(false)} />}

        {open && (
          <nav aria-label="Main menu (phone)" className="space-y-1 border-b border-line bg-surface p-3 md:hidden">
            {links}
            <button type="button" className="mt-2 block w-full rounded-[14px] px-3.5 py-3 text-left text-[0.98rem] font-semibold text-brand-700 hover:bg-brand-50" onClick={() => { setOpen(false); setTour(true); }}>Take a tour</button>
          </nav>
        )}

        <main id="main-content" tabIndex={-1} className="mx-auto max-w-6xl px-4 py-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
