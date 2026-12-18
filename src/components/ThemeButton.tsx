import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

/** A small icon button that switches between light and dark mode. */
export default function ThemeButton({ className = '' }: { className?: string }) {
  const { theme, toggle } = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button type="button" className={`btn-secondary min-w-[46px] shrink-0 px-3 ${className}`} onClick={toggle}
      aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
      {theme === 'dark' ? <Sun size={18} className="shrink-0" aria-hidden /> : <Moon size={18} className="shrink-0" aria-hidden />}
    </button>
  );
}
