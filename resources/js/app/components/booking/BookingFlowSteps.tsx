import { BookingIcon } from './BookingIcon';
export function BookingFlowSteps({ step }: { step: 1 | 2 | 3 }) {
    return (
        <ol aria-label="予約の流れ" className="flex items-center justify-between px-1 pb-0.5">
            {['内容確認', '承諾待ち', '予約確定'].map((label, i) => (
                <li
                    key={label}
                    aria-current={step === i + 1 ? 'step' : undefined}
                    className={
                        'flex items-center gap-1.5 text-xs font-semibold sm:text-sm ' +
                        (i < step ? 'text-[#21664e]' : 'text-slate-500')
                    }
                >
                    <span
                        className={
                            'grid size-5 place-items-center rounded-full text-[11px] ' +
                            (i < step ? 'bg-[#21664e] text-white' : 'border border-slate-300 bg-white')
                        }
                    >
                        {i + 1 < step ? <BookingIcon name="check" className="size-3" /> : i + 1}
                    </span>
                    {label}
                    {i < 2 && <BookingIcon name="arrow" className="ml-1 size-3 text-slate-400 sm:ml-8" />}
                </li>
            ))}
        </ol>
    );
}
