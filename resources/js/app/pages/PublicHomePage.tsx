import { useAuth } from '../hooks/useAuth';
import { TherapistBrowsePage } from './TherapistBrowsePage';
import { UserTherapistSearchPage } from './UserTherapistSearchPage';

export function PublicHomePage() {
    const { activeRole, hasRole, isAuthenticated } = useAuth();
    if (isAuthenticated && activeRole === 'user' && hasRole('user')) {
        return <UserTherapistSearchPage home />;
    }
    return <TherapistBrowsePage home />;
}
