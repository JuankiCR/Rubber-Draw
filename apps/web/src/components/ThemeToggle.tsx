import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../lib/theme';

interface ThemeToggleProps {
  className?: string;
}

export function ThemeToggle({ className }: ThemeToggleProps) {
  const { resolvedTheme, toggleTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const label = isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';

  return (
    <button
      type="button"
      className={`btn btn-ghost btn-icon rd-theme-toggle${className ? ` ${className}` : ''}`}
      onClick={toggleTheme}
      aria-label={label}
      title={label}
    >
      <span className="rd-icon-swap" aria-hidden="true">
        <span className={`rd-icon-slot ${isDark ? 'is-visible' : 'is-hidden'}`}>
          <Sun size={16} strokeWidth={1.75} />
        </span>
        <span className={`rd-icon-slot ${isDark ? 'is-hidden' : 'is-visible'}`}>
          <Moon size={16} strokeWidth={1.75} />
        </span>
      </span>
    </button>
  );
}
