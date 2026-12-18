import { useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { ApiError, apiRequest, unwrapData } from '../../lib/api';
import type { ApiEnvelope, TherapistMenu, TherapistPricingRuleRecord as Rule } from '../../lib/types';
import {
    CATEGORICAL_OPERATOR_OPTIONS,
    CREATE_RULE_TYPE_OPTIONS,
    HEIGHT_OPERATOR_OPTIONS,
    PROFILE_FIELD_OPTIONS,
    RULE_TYPE_OPTIONS,
    isHeight,
    isMulti,
    ruleDraft,
    rulePayload,
    rulesEndpoint,
    validateRule,
    valueOptions,
    type Draft,
} from '../../lib/therapistPricing';
import { SettingsDialog } from '../SettingsDialog';

const card = 'rounded-2xl border border-slate-200 bg-white p-4 text-sm font-semibold';
const input =
    'min-h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 text-base font-normal focus:border-[#21664e] focus:outline-2 focus:outline-[#bde1cf]';
const choice =
    'min-h-11 rounded-xl border border-slate-200 bg-white px-1 text-[13px] font-semibold aria-pressed:border-[#21664e] aria-pressed:bg-[#e9f5ee] aria-pressed:text-[#19543f]';
const hint = 'mt-2 text-xs leading-5 font-normal text-slate-600';

function NumberField({
    label,
    value,
    change,
    placeholder,
    unit,
}: {
    label: string;
    value: string;
    change: (v: string) => void;
    placeholder?: string;
    unit?: string;
}) {
    return (
        <label className="block min-w-0 flex-1">
            {label}
            <span className="relative mt-2 block">
                <input
                    inputMode="numeric"
                    aria-label={label}
                    className={input + (unit ? ' pr-10' : '')}
                    value={value}
                    placeholder={placeholder}
                    onChange={(e) => change(e.target.value.normalize('NFKC').replace(/[,\s]/g, ''))}
                />
                {unit && (
                    <span className="absolute top-1/2 right-3 -translate-y-1/2 font-normal text-slate-600">{unit}</span>
                )}
            </span>
        </label>
    );
}

function Conditions({ d, patch, legacy }: { d: Draft; patch: (v: Partial<Draft>) => void; legacy: boolean }) {
    const height = isHeight(d);
    const multi = isMulti(d.operator);
    const options = valueOptions(d.type, d.field);
    const profile = d.type === 'user_profile_attribute';
    return (
        <section className={card}>
            <h3>適用条件</h3>
            <div className={'my-3 grid gap-1.5 ' + (legacy ? 'grid-cols-2' : 'grid-cols-[1fr_1fr_1.4fr]')}>
                {(legacy ? RULE_TYPE_OPTIONS : CREATE_RULE_TYPE_OPTIONS).map((o) => (
                    <button
                        type="button"
                        className={choice}
                        key={o.value}
                        aria-pressed={d.type === o.value}
                        onClick={() => {
                            if (d.type !== o.value) patch({ type: o.value, operator: 'equals', values: [] });
                        }}
                    >
                        {o.label}
                    </button>
                ))}
            </div>
            {d.type === 'time_band' ? (
                <>
                    <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                        {(['start', 'end'] as const).map((key) => (
                            <label
                                key={key}
                                className={
                                    'min-w-0 text-[13px] text-slate-600 ' +
                                    (key === 'end' ? 'col-start-3 row-start-1' : 'col-start-1 row-start-1')
                                }
                            >
                                {key === 'start' ? '開始' : '終了'}
                                <select
                                    className={input + ' mt-1 text-[#17202b]'}
                                    value={d[key]}
                                    aria-label={key === 'start' ? '開始時刻' : '終了時刻'}
                                    onChange={(e) => patch({ [key]: Number(e.target.value) })}
                                >
                                    {Array.from({ length: 24 }, (_, h) => (
                                        <option key={h} value={h}>
                                            {key === 'end' && h < d.start ? '翌' : ''}
                                            {h}:00
                                        </option>
                                    ))}
                                </select>
                            </label>
                        ))}
                        <span className="col-start-2 row-start-1 pb-3.5 text-slate-500">〜</span>
                    </div>
                    <p className={hint}>
                        {d.start === d.end
                            ? '開始と終了には異なる時刻を選んでください。'
                            : '予約開始が' +
                              d.start +
                              ':00以降、' +
                              (d.end < d.start ? '翌' : '') +
                              d.end +
                              ':00未満（日本時間）'}
                    </p>
                </>
            ) : (
                <>
                    <div className="space-y-2">
                        {profile && (
                            <select
                                aria-label="利用者プロフィールの項目"
                                className={input}
                                value={d.field}
                                onChange={(e) => patch({ field: e.target.value, operator: 'equals', values: [] })}
                            >
                                {PROFILE_FIELD_OPTIONS.map((o) => (
                                    <option key={o.value} value={o.value}>
                                        {o.label}
                                    </option>
                                ))}
                            </select>
                        )}
                        <select
                            aria-label="比較方法"
                            className={input}
                            value={d.operator}
                            onChange={(e) => {
                                const operator = e.target.value;
                                patch({
                                    operator,
                                    values:
                                        isMulti(operator) || operator === 'between' ? d.values : d.values.slice(0, 1),
                                });
                            }}
                        >
                            {(height ? HEIGHT_OPERATOR_OPTIONS : CATEGORICAL_OPERATOR_OPTIONS).map((o) => (
                                <option key={o.value} value={o.value}>
                                    {o.label}
                                </option>
                            ))}
                        </select>
                    </div>
                    {height ? (
                        <div className="mt-3 flex gap-2">
                            <NumberField
                                label={d.operator === 'between' ? '身長の下限' : '身長'}
                                value={d.values[0] ?? ''}
                                unit="cm"
                                change={(v) => patch({ values: [v, ...d.values.slice(1)] })}
                            />
                            {d.operator === 'between' && (
                                <NumberField
                                    label="身長の上限"
                                    value={d.values[1] ?? ''}
                                    unit="cm"
                                    change={(v) => patch({ values: [d.values[0] ?? '', v] })}
                                />
                            )}
                        </div>
                    ) : (
                        <>
                            {multi && <p className={hint}>複数選択できます。</p>}
                            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                                {options.map((o) => {
                                    const selected = d.values.includes(o.value);
                                    return (
                                        <button
                                            type="button"
                                            key={o.value}
                                            className={choice}
                                            aria-pressed={selected}
                                            onClick={() =>
                                                patch({
                                                    values: !multi
                                                        ? [o.value]
                                                        : selected
                                                          ? d.values.filter((v) => v !== o.value)
                                                          : [...d.values, o.value],
                                                })
                                            }
                                        >
                                            {o.label}
                                        </button>
                                    );
                                })}
                            </div>
                            {d.type === 'walking_time_range' && !multi && d.values[0] === 'within_60_min' && (
                                <p className={hint}>「60分以内」は15分や30分の移動も含みます。</p>
                            )}
                        </>
                    )}
                </>
            )}
        </section>
    );
}

export function PricingRuleEditor({
    rule,
    menus,
    finish,
}: {
    rule: Rule | null;
    menus: TherapistMenu[];
    finish: (message?: string, saved?: Rule) => void;
}) {
    const { token } = useAuth();
    const [initial] = useState(() => ruleDraft(rule));
    const [d, setDraft] = useState(initial);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const percent = d.unit === 'percentage';
    const selected = menus.find((m) => m.public_id === d.menu);
    const path = rule ? rulesEndpoint + '/' + rule.id : rulesEndpoint;
    function patch(fields: Partial<Draft>) {
        setDraft((prev) => ({ ...prev, ...fields }));
        setError('');
    }
    async function save(remove = false) {
        if (!token || busy) return;
        if (remove) {
            if (!rule || !window.confirm('この料金ルールを削除しますか？')) return;
        } else {
            const message = validateRule(d);
            if (message) {
                setError(message);
                return;
            }
        }
        setBusy(true);
        try {
            if (remove) {
                await apiRequest(path, { method: 'DELETE', token });
                finish('料金ルールを削除しました。');
            } else {
                const saved = unwrapData(
                    await apiRequest<ApiEnvelope<Rule>>(path, {
                        method: rule ? 'PATCH' : 'POST',
                        token,
                        body: rulePayload(d),
                    }),
                );
                finish(rule ? '料金ルールを更新しました。' : '料金ルールを追加しました。', saved);
            }
        } catch (e) {
            setError(e instanceof ApiError ? e.message : '料金ルールの変更に失敗しました。もう一度お試しください。');
        } finally {
            setBusy(false);
        }
    }
    return (
        <SettingsDialog
            title={rule ? '料金ルールを編集' : '料金ルールを追加'}
            action={rule ? '変更を保存' : 'ルールを追加'}
            busy={busy}
            dirty={JSON.stringify(initial) !== JSON.stringify(d)}
            cancel={() => finish()}
            submit={() => void save()}
            error={error}
        >
            <section className={card}>
                <div className="-mt-2 mb-1 flex items-center justify-between gap-1">
                    <label htmlFor="rule-menu">対象メニュー</label>
                    <button
                        type="button"
                        className="flex min-h-11 items-center gap-2 font-semibold text-[#19543f]"
                        role="switch"
                        aria-checked={d.active}
                        aria-label="ルールを有効にする"
                        onClick={() => patch({ active: !d.active })}
                    >
                        <span>{d.active ? '有効' : '停止中'}</span>
                        <span
                            className={
                                'flex h-7 w-12 shrink-0 rounded-full p-1 ' +
                                (d.active ? 'justify-end bg-[#19543f]' : 'bg-slate-400')
                            }
                        >
                            <span className="size-5 rounded-full bg-white" />
                        </span>
                    </button>
                </div>
                <select
                    id="rule-menu"
                    aria-label="対象メニュー"
                    className={input}
                    value={d.menu}
                    onChange={(e) => patch({ menu: e.target.value })}
                >
                    <option value="">全メニュー</option>
                    {menus.map((m) => (
                        <option key={m.public_id} value={m.public_id}>
                            {m.name}
                            {m.is_free ? '（無料）' : ''}
                            {!m.is_active ? '（非公開）' : ''}
                        </option>
                    ))}
                </select>
                {!d.active && <p className={hint}>停止中は見積もりに反映されません。</p>}
                {d.active && (!d.menu || selected?.is_free) && <p className={hint}>無料メニューには適用されません。</p>}
            </section>
            <Conditions d={d} patch={patch} legacy={rule?.rule_type === 'demand_level'} />
            <section className={card}>
                <h3>料金の調整</h3>
                <div className="mt-3 mb-2 grid grid-cols-2 gap-2">
                    <button
                        type="button"
                        className={choice}
                        aria-pressed={!d.discount}
                        onClick={() => patch({ discount: false })}
                    >
                        ＋ 加算
                    </button>
                    <button
                        type="button"
                        className={choice}
                        aria-pressed={d.discount}
                        onClick={() => patch({ discount: true })}
                    >
                        − 割引
                    </button>
                </div>
                <div className="flex items-end gap-3">
                    <NumberField
                        label={percent ? '割合' : '金額'}
                        value={d.amount}
                        change={(amount) => patch({ amount })}
                        placeholder={percent ? '例 10' : '例 1500'}
                    />
                    <div className="flex min-h-12 shrink-0 items-stretch gap-1">
                        <button
                            type="button"
                            className={choice + ' min-w-11'}
                            aria-pressed={!percent}
                            onClick={() => {
                                if (percent) patch({ unit: 'fixed_amount', amount: '' });
                            }}
                        >
                            円
                        </button>
                        <button
                            type="button"
                            className={choice + ' min-w-11'}
                            aria-pressed={percent}
                            onClick={() => {
                                if (!percent) patch({ unit: 'percentage', amount: '' });
                            }}
                        >
                            ％
                        </button>
                    </div>
                </div>
                {(percent || d.discount) && (
                    <p className={hint}>
                        {percent ? '基本料金に対する割合です。' : ''}
                        {d.discount ? 'マイナス記号は不要です。' : ''}
                    </p>
                )}
            </section>
            <details className={card + ' py-0'}>
                <summary className="cursor-pointer py-4">優先度・料金の下限と上限</summary>
                <div className="pb-4">
                    <NumberField
                        label="優先度"
                        value={d.priority}
                        change={(priority) => patch({ priority })}
                        placeholder="100"
                    />
                    <p className={hint}>小さい数字から順に適用します。同じ場合は、メニュー個別のルールが先です。</p>
                    <div className="mt-3 grid grid-cols-2 gap-3">
                        <NumberField
                            label="下限"
                            value={d.min}
                            change={(min) => patch({ min })}
                            placeholder="なし"
                            unit="円"
                        />
                        <NumberField
                            label="上限"
                            value={d.max}
                            change={(max) => patch({ max })}
                            placeholder="なし"
                            unit="円"
                        />
                    </div>
                    <p className={hint}>このルールを適用した直後の小計に対する制限です。</p>
                </div>
            </details>
            {rule && (
                <button
                    type="button"
                    className="min-h-12 w-full text-sm font-semibold text-rose-700"
                    onClick={() => void save(true)}
                >
                    このルールを削除
                </button>
            )}
        </SettingsDialog>
    );
}
