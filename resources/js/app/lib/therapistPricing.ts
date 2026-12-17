import type { TherapistPricingRuleRecord as Rule } from './types';

interface SelectOption {
    value: string;
    label: string;
}

export const RULE_TYPE_OPTIONS: SelectOption[] = [
    { value: 'time_band', label: '時間帯' },
    { value: 'walking_time_range', label: '移動時間' },
    { value: 'user_profile_attribute', label: 'プロフィール' },
    { value: 'demand_level', label: '需要レベル（旧仕様）' },
];

export const CREATE_RULE_TYPE_OPTIONS = RULE_TYPE_OPTIONS.filter((option) => option.value !== 'demand_level');

export const PROFILE_FIELD_OPTIONS: SelectOption[] = [
    { value: 'age_range', label: '年代' },
    { value: 'body_type', label: '体型' },
    { value: 'height_cm', label: '身長' },
    { value: 'weight_range', label: '体重帯' },
    { value: 'sexual_orientation', label: '指向' },
    { value: 'gender_identity', label: '性自認' },
];

const PROFILE_FIELD_VALUE_OPTIONS: Record<string, SelectOption[]> = {
    age_range: [
        { value: '18_24', label: '18-24歳' },
        { value: '20s', label: '20代' },
        { value: '30s', label: '30代' },
        { value: '40s', label: '40代' },
        { value: '50s', label: '50代' },
        { value: '60_plus', label: '60歳以上' },
    ],
    body_type: [
        { value: 'slim', label: '細身' },
        { value: 'average', label: '普通' },
        { value: 'muscular', label: '筋肉質' },
        { value: 'chubby', label: 'ぽっちゃり' },
        { value: 'large', label: '大柄' },
        { value: 'other', label: 'その他' },
    ],
    weight_range: [
        { value: '40_49', label: '40-49kg' },
        { value: '50_59', label: '50-59kg' },
        { value: '60_69', label: '60-69kg' },
        { value: '70_79', label: '70-79kg' },
        { value: '80_89', label: '80-89kg' },
        { value: '90_plus', label: '90kg以上' },
    ],
    sexual_orientation: [
        { value: 'gay', label: 'ゲイ' },
        { value: 'bi', label: 'バイ' },
        { value: 'straight', label: 'ストレート' },
        { value: 'other', label: 'その他' },
        { value: 'no_answer', label: '回答しない' },
    ],
    gender_identity: [
        { value: 'cis_male', label: 'シス男性' },
        { value: 'trans_male', label: 'トランス男性' },
        { value: 'other', label: 'その他' },
        { value: 'no_answer', label: '回答しない' },
    ],
};

export const HEIGHT_OPERATOR_OPTIONS: SelectOption[] = [
    { value: 'equals', label: '等しい' },
    { value: 'not_equals', label: '等しくない' },
    { value: 'gte', label: '以上' },
    { value: 'lte', label: '以下' },
    { value: 'between', label: '範囲指定' },
];

export const CATEGORICAL_OPERATOR_OPTIONS: SelectOption[] = [
    { value: 'equals', label: '選んだ項目に一致' },
    { value: 'not_equals', label: '選んだ項目を除く' },
    { value: 'in', label: 'いずれかに一致（複数選択）' },
    { value: 'not_in', label: 'すべて除く（複数選択）' },
];

const WALKING_TIME_OPTIONS: SelectOption[] = [
    { value: 'within_15_min', label: '15分以内' },
    { value: 'within_30_min', label: '30分以内' },
    { value: 'within_60_min', label: '60分以内' },
    { value: 'outside_area', label: '対応範囲外' },
];

const DEMAND_LEVEL_OPTIONS: SelectOption[] = [
    { value: 'normal', label: '通常' },
    { value: 'busy', label: '混雑' },
    { value: 'peak', label: 'ピーク' },
];

export const rulesEndpoint = '/me/therapist/pricing-rules';

export function valueOptions(type: string, field: string) {
    if (type === 'walking_time_range') return WALKING_TIME_OPTIONS;
    if (type === 'demand_level') return DEMAND_LEVEL_OPTIONS;
    return PROFILE_FIELD_VALUE_OPTIONS[field] ?? [];
}

export function ruleDraft(rule: Rule | null) {
    const c = rule?.condition ?? {};
    return {
        menu: rule?.therapist_menu_id ?? '',
        type: rule?.rule_type ?? 'time_band',
        field: String(c.field ?? 'age_range'),
        operator: String(c.operator ?? 'equals'),
        values: Array.isArray(c.values) ? c.values.map(String) : c.value == null ? [] : [String(c.value)],
        start: Number(c.start_hour ?? 20),
        end: Number(c.end_hour ?? 23),
        discount: (rule?.adjustment_amount ?? 0) < 0,
        unit: rule?.adjustment_type ?? 'fixed_amount',
        amount: rule ? String(Math.abs(rule.adjustment_amount)) : '',
        min: String(rule?.min_price_amount ?? ''),
        max: String(rule?.max_price_amount ?? ''),
        priority: String(rule?.priority ?? 100),
        active: rule?.is_active ?? true,
    };
}
export type Draft = ReturnType<typeof ruleDraft>;

export function isHeight(d: Draft) {
    return d.type === 'user_profile_attribute' && d.field === 'height_cm';
}
export function isMulti(operator: string) {
    return operator === 'in' || operator === 'not_in';
}

export function conditionLabel(d: Draft) {
    if (d.type === 'time_band') return d.start + ':00〜' + (d.end < d.start ? '翌' : '') + d.end + ':00';
    const prefix =
        d.type === 'user_profile_attribute'
            ? (PROFILE_FIELD_OPTIONS.find((o) => o.value === d.field)?.label ?? d.field) + ' '
            : '';
    const options = valueOptions(d.type, d.field);
    const values = d.values.map((value) => options.find((o) => o.value === value)?.label ?? value);
    const suffix =
        d.operator === 'gte'
            ? '以上'
            : d.operator === 'lte'
              ? '以下'
              : d.operator === 'not_equals' || d.operator === 'not_in'
                ? 'を除く'
                : '';
    return prefix + values.join(isHeight(d) ? '〜' : '・') + (isHeight(d) ? 'cm' : '') + suffix;
}

export function adjustmentLabel(d: Draft) {
    return (
        (d.discount ? '−' : Number(d.amount) ? '＋' : '') +
        Number(d.amount).toLocaleString('ja-JP') +
        (d.unit === 'percentage' ? '%' : '円')
    );
}

function wholeNumber(value: string, limit: number) {
    return /^\d+$/.test(value) && Number(value) <= limit;
}

export function validateRule(d: Draft) {
    if (d.type === 'time_band') {
        if (d.start === d.end) return '開始と終了に異なる時刻を選んでください。';
    } else if (isHeight(d)) {
        if (
            !d.values[0] ||
            (d.operator === 'between' && !d.values[1]) ||
            d.values.some((value) => !/^\d+$/.test(value))
        )
            return '身長を整数で入力してください。';
        if (d.operator === 'between' && Number(d.values[0]) > Number(d.values[1]))
            return '身長は小さい順に入力してください。';
    } else if (!d.values.length) return '条件に当てはまる項目を選んでください。';
    const percent = d.unit === 'percentage';
    const limit = percent ? (d.discount ? 100 : 300) : 300000;
    if (!wholeNumber(d.amount, limit))
        return percent
            ? '割合は0〜' + limit + '％の整数で入力してください。'
            : '金額は0〜300,000円の整数で入力してください。';
    if (d.priority && !wholeNumber(d.priority, 1000)) return '優先度は0〜1,000の整数で入力してください。';
    if ([d.min, d.max].some((n) => n && !wholeNumber(n, 300000)))
        return '下限・上限は0〜300,000円の整数で入力してください。';
    if (d.min && d.max && Number(d.min) > Number(d.max)) return '上限は下限以上にしてください。';
    return '';
}

function buildCondition(d: Draft) {
    if (d.type === 'time_band') return { start_hour: d.start, end_hour: d.end };
    const fields = d.type === 'user_profile_attribute' ? { field: d.field } : {};
    const values = isHeight(d) ? d.values.map(Number) : d.values;
    return {
        ...fields,
        operator: d.operator,
        ...(isMulti(d.operator) || d.operator === 'between' ? { values } : { value: values[0] }),
    };
}

export function rulePayload(d: Draft) {
    return {
        therapist_menu_id: d.menu || null,
        rule_type: d.type,
        condition: buildCondition(d),
        adjustment_type: d.unit,
        adjustment_amount: Number(d.amount) * (d.discount ? -1 : 1),
        min_price_amount: d.min ? Number(d.min) : null,
        max_price_amount: d.max ? Number(d.max) : null,
        priority: Number(d.priority || 100),
        is_active: d.active,
    };
}
