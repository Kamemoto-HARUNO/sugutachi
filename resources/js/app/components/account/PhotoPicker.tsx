import { useEffect, useId, useState, type ReactNode } from 'react';
import { BookingIcon } from '../booking/BookingIcon';

export function PhotoPicker({
    title,
    hint,
    file,
    onChange,
    kind,
    disabled,
    validationError,
}: {
    title: string;
    hint: ReactNode;
    validationError?: string;
    file: File | null;
    onChange: (file: File | null) => void;
    kind: 'document' | 'selfie' | 'profile';
    disabled: boolean;
}) {
    const [preview, setPreview] = useState('');
    const [error, setError] = useState('');
    const errorId = useId();
    const message = error || validationError;
    const isDocument = kind === 'document';
    const formats = ['image/jpeg', 'image/png', 'image/webp'];
    if (isDocument) formats.push('application/pdf');

    useEffect(() => {
        if (!file || file.type === 'application/pdf') {
            setPreview('');
            return;
        }
        const url = URL.createObjectURL(file);
        setPreview(url);
        return () => URL.revokeObjectURL(url);
    }, [file]);

    function select(next: File | undefined) {
        if (!next) return;
        const message = !formats.includes(next.type)
            ? '対応する形式のファイルを選んでください。'
            : next.size > 10 * 1024 * 1024
              ? '10MB以下のファイルを選んでください。'
              : !next.size
                ? '空のファイルです。選び直してください。'
                : '';
        setError(message);
        onChange(message ? null : next);
    }

    return (
        <fieldset disabled={disabled} data-photo={kind} className="min-w-0 scroll-mt-32 space-y-2 disabled:opacity-60">
            <legend className="font-bold">{title}</legend>
            <p className="text-[13px] leading-5 text-slate-600">{hint}</p>
            {message && (
                <p
                    id={errorId}
                    role="alert"
                    className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-800"
                >
                    {message}
                </p>
            )}
            {file && (
                <div className="rounded-xl bg-slate-50 px-3 py-2">
                    {preview && (
                        <img
                            className="mx-auto max-h-48 rounded-lg object-contain"
                            src={preview}
                            alt={title + 'のプレビュー'}
                        />
                    )}
                    <div className="flex items-center gap-2">
                        <BookingIcon name="check" className="size-4 text-emerald-700" />
                        <span className="min-w-0 flex-1 truncate text-xs">{file.name}</span>
                        <button
                            type="button"
                            className="min-h-11 text-sm font-bold text-red-800"
                            onClick={() => onChange(null)}
                        >
                            取り消す
                        </button>
                    </div>
                </div>
            )}
            <div className="grid grid-cols-2 gap-2">
                {[true, false].map((camera) => (
                    <label
                        key={String(camera)}
                        className="relative flex min-h-12 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-1 text-[13px] font-bold hover:bg-slate-50 focus-within:ring-2"
                    >
                        <input
                            type="file"
                            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                            aria-label={title + (camera ? 'を撮影' : 'を選択')}
                            aria-invalid={message ? true : undefined}
                            aria-describedby={message ? errorId : undefined}
                            accept={camera ? 'image/*' : formats.join(',')}
                            capture={camera ? (isDocument ? 'environment' : 'user') : undefined}
                            onChange={(e) => {
                                select(e.target.files?.[0]);
                                e.target.value = '';
                            }}
                        />
                        {camera ? (
                            <svg
                                className="size-5"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                aria-hidden="true"
                            >
                                <path d="M3 7h4l2-3h6l2 3h4v13H3z" strokeLinejoin="round" />
                                <circle cx="12" cy="13" r="4" />
                            </svg>
                        ) : (
                            <BookingIcon name="menu" className="size-4" />
                        )}
                        {camera ? '撮影する' : isDocument ? 'ファイル選択' : '写真を選ぶ'}
                    </label>
                ))}
            </div>
            <p className="text-xs text-slate-500">JPG・PNG・WebP{isDocument && '・PDF'}（10MBまで）</p>
        </fieldset>
    );
}
