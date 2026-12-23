import type { ReactNode } from 'react';
import { formatRoleLabel, type RoleName } from '../../lib/account';
import { modes } from '../../lib/registrationModes';
import { actionButton } from '../booking/BookingAction';
import { BookingIcon } from '../booking/BookingIcon';

const styles = {
    user: {
        hero: 'bg-[#fcf4e6] text-[#754c1b]',
        button: 'bg-[#815721] hover:bg-[#684519]',
        summary: '空き枠を探して予約する',
    },
    therapist: {
        hero: 'bg-[#eaf6ef] text-[#19553f]',
        button: 'bg-[#21664e] hover:bg-[#194e3c]',
        summary: '予約を受けて売上を管理',
    },
    admin: {
        hero: 'bg-blue-50 text-blue-900',
        button: 'bg-blue-900 hover:bg-blue-950',
        summary: '審査やサポートを管理する',
    },
};

type Props = {
    role: RoleName;
    current?: boolean;
    action: string;
    onClick: () => void;
    disabled?: boolean;
    children?: ReactNode;
};

export function ModeCard({ role, current, action, onClick, disabled, children }: Props) {
    const style = styles[role];
    const image = modes.find((mode) => mode.role === role)?.image;
    return (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div
                className={
                    'relative flex min-h-[128px] min-[360px]:min-h-[144px] items-center overflow-hidden p-[16px] sm:px-5 ' +
                    style.hero
                }
            >
                <div className="relative z-10 w-[57%]">
                    {current && (
                        <p className="mb-1.5 inline-flex items-center gap-1 rounded-full bg-white px-2 py-1 text-xs font-bold">
                            <BookingIcon name="check" className="size-3.5 stroke-[2.5]" />
                            選択中
                        </p>
                    )}
                    <h2 className="text-[22px] font-bold leading-[1.45] sm:text-2xl">{formatRoleLabel(role)}</h2>
                    <p className="mt-1 text-[13px] font-medium leading-[1.55] text-balance sm:text-sm">
                        {style.summary}
                    </p>
                </div>
                {image ? (
                    <img
                        src={image}
                        width={640}
                        height={640}
                        alt=""
                        className="pointer-events-none absolute inset-y-0 right-1 h-full w-[43%] object-contain mix-blend-multiply"
                    />
                ) : (
                    <BookingIcon name="shield" className="absolute right-[12%] size-20 opacity-65" />
                )}
            </div>
            <div className="@container space-y-3.5 p-[16px]">
                {children}
                <button
                    type="button"
                    disabled={disabled}
                    onClick={onClick}
                    className={
                        actionButton +
                        ' gap-1.5 py-2 text-white @max-[14rem]:rounded-2xl @max-[14rem]:px-2 ' +
                        style.button
                    }
                >
                    <span className="text-balance">{action}</span>
                    {!disabled && <BookingIcon name="arrow" className="size-4 @max-[14rem]:hidden" />}
                </button>
            </div>
        </section>
    );
}
