import { useLocation, useSearchParams } from 'react-router-dom';
import { inferRoleFromPath, sanitizeAppPath, type RoleName } from '../lib/account';

function returnPath(path: string | null) {
    if (!path || !sanitizeAppPath(path) || /[\\\u0000-\u001f]/.test(path)) return null;
    const url = new URL(path, window.location.origin);
    // Don't send the user back into a nested mode prompt or a sign-in flow.
    if (
        url.origin !== window.location.origin ||
        /^\/(?:\/|(?:role-select|(?:admin\/)?login|register|reset-password)(?:\/|$))/i.test(url.pathname)
    )
        return null;
    return url.pathname + url.search + url.hash;
}

export function useModeDestination() {
    const [params] = useSearchParams();
    const { pathname, state } = useLocation();
    const selecting = /^\/role-select\/?$/i.test(pathname);
    const from = typeof state?.from === 'string' ? state.from : null;
    const destination = selecting ? returnPath(params.get('return_to') ?? from) : null;
    const target = inferRoleFromPath(destination?.split(/[?#]/)[0]);
    const hint = params.get('add_role');
    const requested: RoleName | null = hint === 'user' || hint === 'therapist' ? hint : target;
    function continuation(role: RoleName) {
        if (!destination || (target && target !== role)) return null;
        if (role === 'admin' && /^\/messages(?:[?#/]|$)/.test(destination)) return null;
        return destination;
    }

    return { selecting, requested, destination, continuation };
}
