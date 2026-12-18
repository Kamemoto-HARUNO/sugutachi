import type { HTMLAttributes } from 'react';
import { useVisibleRead } from '../../hooks/useVisibleRead';

// Read only after the received message is visible in the foreground for 500ms.
export function ReadVisibleMessage({ unread, onRead, ...props }: HTMLAttributes<HTMLElement> & {
    unread: boolean;
    onRead: () => Promise<boolean>;
}) {
    const element = useVisibleRead<HTMLElement>(unread ? 'unread' : null, onRead);
    return <article ref={element} {...props} />;
}
