import { useState, type CSSProperties, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff } from 'lucide-react';

interface PasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  wrapperClassName?: string;
  wrapperStyle?: CSSProperties;
}

export function PasswordInput({
  wrapperClassName,
  wrapperStyle,
  className,
  disabled,
  ...inputProps
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const label = visible ? 'Ocultar contraseña' : 'Mostrar contraseña';
  const classes = new Set(['input']);
  if (className) {
    for (const token of className.split(/\s+/)) {
      if (token) classes.add(token);
    }
  }
  const inputClassName = Array.from(classes).join(' ');

  return (
    <div
      className={wrapperClassName ? `password-field ${wrapperClassName}` : 'password-field'}
      style={wrapperStyle}
    >
      <input
        {...inputProps}
        disabled={disabled}
        type={visible ? 'text' : 'password'}
        className={inputClassName}
      />
      <button
        type="button"
        className="password-toggle"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setVisible((v) => !v)}
        aria-pressed={visible}
        aria-label={label}
        title={label}
        disabled={disabled}
      >
        <span className="rd-icon-swap" aria-hidden="true">
          <span className={`rd-icon-slot ${visible ? 'is-hidden' : 'is-visible'}`}>
            <Eye size={16} strokeWidth={1.75} />
          </span>
          <span className={`rd-icon-slot ${visible ? 'is-visible' : 'is-hidden'}`}>
            <EyeOff size={16} strokeWidth={1.75} />
          </span>
        </span>
      </button>
    </div>
  );
}
