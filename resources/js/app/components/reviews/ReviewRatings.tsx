import type { SubmittedReview } from '../../lib/types';

export const aspects = [
    ['rating_manners', 'やり取りのしやすさ'],
    ['rating_skill', '対応の満足度'],
    ['rating_cleanliness', '清潔感'],
    ['rating_safety', '安心感'],
] as const;
export type Aspect = (typeof aspects)[number][0];
export const scores = [1, 2, 3, 4, 5] as const;

export function Star({ filled = true, className = 'size-5' }: { filled?: boolean; className?: string }) {
    return (
        <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className={
                className + ' ' + (filled ? 'fill-[#edaa27] stroke-[#d89415]' : 'fill-slate-50 stroke-slate-400')
            }
            strokeWidth="1.4"
            strokeLinejoin="round"
        >
            <path d="m12 2 3.1 6.45 7.1 1.05-5.12 5.02L18.3 22 12 18.43 5.7 22l1.22-7.48L1.8 9.5l7.1-1.05Z" />
        </svg>
    );
}

export function Stars({ value }: { value: number }) {
    return (
        <span role="img" aria-label={'5点満点中' + value + '点'} className="inline-flex items-center gap-0.5">
            {scores.map((score) => (
                <Star key={score} filled={score <= value} />
            ))}
        </span>
    );
}

export function RatingInput({
    label,
    name,
    value,
    onChange,
    required = false,
}: {
    label: string;
    name: string;
    value: number | null;
    onChange: (score: number | null) => void;
    required?: boolean;
}) {
    return (
        <fieldset className="min-w-0">
            <legend className="sr-only">{label}</legend>
            <div className="flex min-h-11 items-center justify-between gap-1">
                <span aria-hidden="true" className={required ? 'text-base font-bold' : 'text-[13px] font-semibold'}>
                    {label}
                    {required && (
                        <span className="ml-2 rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-800">
                            必須
                        </span>
                    )}
                </span>
                {!required && value !== null ? (
                    <button
                        type="button"
                        aria-label={label + 'をクリア'}
                        onClick={() => onChange(null)}
                        className="min-h-11 px-1 text-xs text-slate-600 underline underline-offset-2"
                    >
                        クリア
                    </button>
                ) : (
                    <span className="text-xs text-slate-600">{value === null ? '未選択' : value + ' / 5'}</span>
                )}
            </div>
            <div className={'mx-auto grid w-full grid-cols-5 ' + (required ? 'max-w-sm' : 'max-w-xs')}>
                {scores.map((score) => (
                    <label
                        key={score}
                        className="relative flex min-h-11 cursor-pointer items-center justify-center rounded-xl focus-within:ring-2 focus-within:ring-slate-500 hover:bg-amber-50"
                    >
                        <input
                            type="radio"
                            className="sr-only"
                            name={name}
                            checked={value === score}
                            required={required}
                            value={score}
                            aria-label={score + '点'}
                            onChange={() => onChange(score)}
                        />
                        <Star filled={score <= (value ?? 0)} className={required ? 'size-9' : 'size-7'} />
                    </label>
                ))}
            </div>
        </fieldset>
    );
}

export function RatingBreakdown({ review }: { review: SubmittedReview }) {
    return (
        <dl className="space-y-2 text-[13px]">
            {aspects.map(([key, label]) => (
                <div key={key} className="flex flex-wrap items-center justify-between gap-1">
                    <dt className="text-slate-600">{label}</dt>
                    <dd className="flex items-center">
                        {review[key] === null ? (
                            <span className="text-xs text-slate-500">未評価</span>
                        ) : (
                            <Stars value={review[key]} />
                        )}
                    </dd>
                </div>
            ))}
        </dl>
    );
}
