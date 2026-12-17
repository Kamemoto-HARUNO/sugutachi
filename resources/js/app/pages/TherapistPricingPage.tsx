import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { LoadingScreen } from '../components/LoadingScreen';
import { BookingIcon } from '../components/booking/BookingIcon';
import { PricingRuleEditor } from '../components/therapist/PricingRuleEditor';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { apiRequest, unwrapData } from '../lib/api';
import { RULE_TYPE_OPTIONS, adjustmentLabel, conditionLabel, ruleDraft, rulesEndpoint } from '../lib/therapistPricing';
import type {
    ApiEnvelope,
    TherapistMenu,
    TherapistPricingRuleRecord as Rule,
    TherapistProfileRecord,
} from '../lib/types';

const container = 'mx-auto w-full max-w-[720px] px-4 sm:px-6';
const statuses = ['すべて', '有効', '停止中'] as const;
type Status = (typeof statuses)[number];
function matchesStatus(rule: Rule, status: Status) {
    return status === 'すべて' || rule.is_active === (status === '有効');
}

function RuleCard({ rule, edit }: { rule: Rule; edit: () => void }) {
    const d = ruleDraft(rule);
    const label = RULE_TYPE_OPTIONS.find((o) => o.value === d.type)?.label;
    const icon =
        d.type === 'time_band'
            ? 'clock'
            : d.type === 'walking_time_range'
              ? 'pin'
              : d.type === 'user_profile_attribute'
                ? 'person'
                : 'history';
    return (
        <button
            type="button"
            id={'rule-' + rule.id}
            onClick={edit}
            className="flex w-full items-center gap-2 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm hover:border-slate-400 sm:p-5"
        >
            <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-600">
                    <span
                        className={
                            'rounded-md px-2 py-1 font-bold ' +
                            (d.active ? 'bg-[#e6f3eb] text-[#19543f]' : 'bg-slate-100 text-slate-600')
                        }
                    >
                        {d.active ? '有効' : '停止中'}
                    </span>
                    <span className="flex items-center gap-1">
                        <BookingIcon name={icon} className="size-4" />
                        {label}
                    </span>
                    <span className="ml-auto">優先度 {d.priority}</span>
                </span>
                <span className="my-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 font-bold">
                    <span className="text-[17px] sm:text-lg">{conditionLabel(d)}</span>
                    <span
                        className={
                            'text-xl tabular-nums ' +
                            (!d.active ? 'text-slate-600' : d.discount ? 'text-[#19543f]' : 'text-[#974414]')
                        }
                    >
                        {adjustmentLabel(d)}
                    </span>
                </span>
                <span className="flex items-center gap-1.5 text-[13px] text-slate-600">
                    <BookingIcon name="menu" className="size-4" />
                    {rule.therapist_menu?.name ?? '全メニュー'}
                </span>
                {(d.min || d.max) && (
                    <span className="mt-2 flex flex-wrap gap-x-3 text-xs text-slate-600">
                        {d.min && <span>下限 {Number(d.min).toLocaleString('ja-JP')}円</span>}
                        {d.max && <span>上限 {Number(d.max).toLocaleString('ja-JP')}円</span>}
                    </span>
                )}
            </span>
            <BookingIcon name="arrow" className="size-4 text-slate-400" />
        </button>
    );
}

export function TherapistPricingPage() {
    usePageTitle('料金ルール');
    const { token } = useAuth();
    const [menus, setMenus] = useState<TherapistMenu[]>([]);
    const [rules, setRules] = useState<Rule[]>([]);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [message, setMessage] = useState('');
    const [status, setStatus] = useState<Status>('すべて');
    const [type, setType] = useState('');
    const [editor, setEditor] = useState<'add' | Rule | null>(null);
    const savedId = useRef<number | undefined>(undefined);
    const list = useRef<HTMLDivElement>(null);

    const load = useCallback(
        async (signal?: AbortSignal) => {
            if (!token) return;
            setLoading(true);
            try {
                const [profile, data] = await Promise.all([
                    apiRequest<ApiEnvelope<TherapistProfileRecord>>('/me/therapist-profile', { token, signal }),
                    apiRequest<ApiEnvelope<Rule[]>>(rulesEndpoint, { token, signal }),
                ]);
                if (signal?.aborted) return;
                setMenus(unwrapData(profile).menus);
                setRules(unwrapData(data));
                setFailed(false);
            } catch {
                if (!signal?.aborted) setFailed(true);
            } finally {
                if (!signal?.aborted) setLoading(false);
            }
        },
        [token],
    );
    useEffect(() => {
        const controller = new AbortController();
        void load(controller.signal);
        return () => controller.abort();
    }, [load]);
    useEffect(() => {
        if (!savedId.current || loading || failed) return;
        const card = document.getElementById('rule-' + savedId.current);
        savedId.current = undefined;
        card?.focus({ preventScroll: true });
        card?.scrollIntoView({ block: 'nearest' });
    }, [rules, loading, failed]);

    function open(next: Rule | 'add') {
        setMessage('');
        setEditor(next);
    }
    function finish(result?: string, saved?: Rule) {
        setEditor(null);
        if (!result) return;
        if (!saved && visible.length === 1) filter('すべて', '');
        setMessage(result);
        if (saved) {
            if (!matchesStatus(saved, status)) setStatus('すべて');
            if (type !== saved.rule_type) setType('');
            savedId.current = saved.id;
        }
        void load();
    }

    function filter(nextStatus: Status, nextType: string) {
        setMessage('');
        setStatus(nextStatus);
        setType(nextType);
        list.current?.scrollTo(0, 0);
    }

    if (loading && !message)
        return <LoadingScreen title="料金ルールを読み込み中" message="メニューと適用条件を確認しています。" />;
    const filtered = rules.filter((r) => !type || r.rule_type === type);
    const visible = filtered.filter((r) => matchesStatus(r, status));
    return (
        <main className="flex h-[calc(100dvh-var(--mode-bar-height,0px))] flex-col bg-[#f5f6f7] text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            <header className="shrink-0 border-b border-slate-200 bg-white">
                <div className={container + ' grid min-h-15 grid-cols-[1fr_auto_1fr] items-center sm:min-h-17'}>
                    <Link
                        to="/therapist/dashboard"
                        className="flex min-h-11 items-center gap-1 justify-self-start text-[13px] font-semibold hover:underline sm:text-sm"
                    >
                        <BookingIcon name="back" />
                        マイページ
                    </Link>
                    <h1 className="text-base font-bold sm:text-lg">料金ルール</h1>
                    <Link
                        to="/therapist/menus"
                        className="flex min-h-11 items-center gap-1 justify-self-end text-[13px] font-semibold hover:underline sm:text-sm"
                    >
                        メニュー
                        <BookingIcon name="arrow" className="size-4" />
                    </Link>
                </div>
                {!failed && rules.length > 0 && (
                    <div className={container + ' grid grid-cols-3'}>
                        {statuses.map((s) => (
                            <button
                                type="button"
                                key={s}
                                disabled={loading}
                                aria-pressed={status === s}
                                onClick={() => filter(s, type)}
                                className="min-h-11 border-b-[3px] border-transparent text-[13px] font-semibold text-slate-500 aria-pressed:border-[#19543f] aria-pressed:text-[#19543f] sm:text-sm"
                            >
                                {s}{' '}
                                <span className="ml-1 tabular-nums">
                                    {filtered.filter((r) => matchesStatus(r, s)).length}
                                </span>
                            </button>
                        ))}
                    </div>
                )}
            </header>
            {message && (
                <div className={container + ' shrink-0'}>
                    <p
                        role="status"
                        className="mt-3 flex items-center gap-2 rounded-xl bg-[#e6f3eb] p-3 text-sm font-semibold text-[#19543f]"
                    >
                        <BookingIcon name="check" />
                        {message}
                    </p>
                </div>
            )}
            <div inert={loading} ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <div className={container + ' pb-4'}>
                    {failed ? (
                        <div
                            role="alert"
                            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
                        >
                            最新の料金ルールを取得できませんでした。
                            <button
                                type="button"
                                className="min-h-11 underline"
                                disabled={loading}
                                onClick={() => void load()}
                            >
                                再読み込み
                            </button>
                        </div>
                    ) : rules.length === 0 ? (
                        <div className="mt-5 rounded-2xl border border-slate-200 bg-white px-5 py-9 text-center">
                            <BookingIcon name="clock" className="mx-auto mb-4 size-8 text-[#19543f]" />
                            <h2 className="font-bold">料金ルールはまだありません</h2>
                            <p className="mt-2 text-sm leading-6 text-slate-600">
                                夜間の加算や昼間の割引など、条件に合わせて料金を調整できます。
                            </p>
                        </div>
                    ) : (
                        <>
                            <div className="flex min-h-15 flex-wrap items-center justify-between gap-1 text-[13px] text-slate-600">
                                <span>{visible.length}件・適用順</span>
                                <label className="flex min-h-11 max-w-full items-center gap-1 font-semibold text-[#19543f]">
                                    <BookingIcon name="filter" className="size-4" />
                                    <select
                                        aria-label="条件の種類で絞り込み"
                                        className="min-h-11 min-w-0 bg-transparent"
                                        value={type}
                                        onChange={(e) => filter(status, e.target.value)}
                                    >
                                        <option value="">すべての条件</option>
                                        {RULE_TYPE_OPTIONS.filter(
                                            (o) =>
                                                o.value !== 'demand_level' ||
                                                rules.some((r) => r.rule_type === o.value),
                                        ).map((o) => (
                                            <option key={o.value} value={o.value}>
                                                {o.label}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            </div>
                            <div className="space-y-3">
                                {visible.map((rule) => (
                                    <RuleCard key={rule.id} rule={rule} edit={() => open(rule)} />
                                ))}
                                {!visible.length && (
                                    <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm">
                                        該当するルールはありません。
                                        <button
                                            type="button"
                                            className="block min-h-11 w-full font-semibold text-[#19543f] underline"
                                            onClick={() => filter('すべて', '')}
                                        >
                                            絞り込みを解除
                                        </button>
                                    </div>
                                )}
                            </div>
                            <p className="mt-4 text-xs leading-5 text-slate-600">
                                優先度の小さい順に適用します。無料メニューは対象外です。
                            </p>
                        </>
                    )}
                    <div className="mt-4 flex justify-center gap-6 text-[13px] font-medium text-slate-600">
                        <Link className="flex min-h-11 items-center gap-1 hover:underline" to="/therapist/profile">
                            プロフィール
                            <BookingIcon name="arrow" className="size-3.5" />
                        </Link>
                        <Link className="flex min-h-11 items-center gap-1 hover:underline" to="/therapist/onboarding">
                            準備状況
                            <BookingIcon name="arrow" className="size-3.5" />
                        </Link>
                    </div>
                </div>
            </div>
            {!failed && (
                <div className="shrink-0 border-t border-slate-200 bg-white pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
                    <div className={container}>
                        <button
                            type="button"
                            disabled={loading}
                            onClick={() => open('add')}
                            className="flex min-h-13 w-full items-center justify-center gap-2 rounded-xl bg-[#19543f] font-bold text-white hover:bg-[#103e2e] disabled:opacity-60"
                        >
                            <span aria-hidden="true" className="text-xl font-normal">
                                ＋
                            </span>
                            料金ルールを追加
                        </button>
                    </div>
                </div>
            )}
            {editor && <PricingRuleEditor rule={editor === 'add' ? null : editor} menus={menus} finish={finish} />}
        </main>
    );
}
