import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

/** A small icon button that switches between light and dark mode. */
export default function ThemeButton({ className = '' }: { className?: string }) {
  const { theme, toggle } = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button type="button" className={`btn-secondary h-[46px] w-[46px] shrink-0 p-0 ${className}`} onClick={toggle}
      aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
      {theme === 'dark' ? <Sun className="h-4 w-4" aria-hidden /> : <Moon className="h-4 w-4" aria-hidden />}
    </button>
  );
}
