import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { usePageTitle } from '../../hooks/usePageTitle';
import { formatRoleLabel, getRoleDashboardPath, type RoleName } from '../../lib/account';
import { DashboardListLayout } from '../discovery/DashboardListLayout';
import { ModeCard } from './ModeCard';

export function RoleAccessPrompt({ role, onContinue }: { role: RoleName; onContinue: () => void }) {
    const navigate = useNavigate();
    const { activeRole } = useAuth();
    const home = activeRole ? getRoleDashboardPath(activeRole) : '/';
    const label = formatRoleLabel(role);
    usePageTitle('モード切り替え');
    return (
        <DashboardListLayout
            role={activeRole === 'therapist' ? 'therapist' : 'user'}
            title={
                <>
                    <span className="inline-block">モード</span>
                    <span className="inline-block">切り替え</span>
                </>
            }
            back={{ to: home, label: activeRole === 'admin' ? '管理画面' : 'マイページ' }}
        >
            <div className="mx-auto max-w-md">
                <ModeCard role={role} action={label + 'に切り替えて開く'} onClick={onContinue}>
                    <p className="leading-6">
                        このページは{label}モードで開きます。切り替えると、使用するプロフィールが変わります。
                    </p>
                </ModeCard>
                <button
                    type="button"
                    onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate(home, { replace: true }))}
                    className="mt-3 min-h-12 w-full font-semibold underline underline-offset-4"
                >
                    切り替えずに戻る
                </button>
            </div>
        </DashboardListLayout>
    );
}
