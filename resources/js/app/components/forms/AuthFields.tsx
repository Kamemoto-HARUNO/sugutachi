import { useState, type ComponentProps, type ReactNode } from 'react';
import { PasswordVisibilityToggleButton } from './PasswordVisibilityToggleButton';

export function AuthHeading({ title, action }: { title: string; action?: ReactNode }) {
    return (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h1 className="text-[22px] font-bold tracking-tight sm:text-2xl">{title}</h1>
            {action}
        </div>
    );
}

export function AuthError({ message }: { message?: string }) {
    return message ? (
        <p role="alert" className="rounded-xl bg-red-50 p-3 leading-5 text-red-800">
            {message}
        </p>
    ) : null;
}

type FieldProps = ComponentProps<'input'> & {
    id: string;
    label: string;
    error?: string;
    hint?: string;
};

export function AuthField({ id, label, error, hint, type = 'text', ...props }: FieldProps) {
    const [visible, setVisible] = useState(false);
    const password = type === 'password';
    return (
        <div className="min-w-0">
            <label htmlFor={id} className="mb-1.5 flex flex-wrap items-center gap-x-2 font-semibold">
                {label}
                {hint && <span className="text-xs font-normal text-slate-600">{hint}</span>}
            </label>
            <div className="relative">
                <input
                    {...props}
                    id={id}
                    name={id}
                    type={password && visible ? 'text' : type}
                    aria-invalid={!!error}
                    aria-describedby={error ? id + '-error' : undefined}
                    className={
                        'block min-h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none placeholder:text-slate-400 read-only:bg-slate-50 focus:border-[#21664e] focus:ring-2 focus:ring-[#21664e]/15 aria-invalid:border-red-600 ' +
                        (password ? 'pr-12' : '')
                    }
                />
                {password && (
                    <PasswordVisibilityToggleButton
                        isVisible={visible}
                        label={label}
                        onClick={() => setVisible(!visible)}
                    />
                )}
            </div>
            {error && (
                <p id={id + '-error'} className="mt-1.5 text-[13px] text-red-700" role="alert">
                    {error}
                </p>
            )}
        </div>
    );
}
