export function FavoriteIcon({ saved = false, className = 'size-4' }: { saved?: boolean; className?: string }) {
    return (
        <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill={saved ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
            className={`shrink-0 ${className}${saved ? ' text-[#a56610]' : ''}`}
        >
            <path d="M5 3h14v18l-7-4-7 4z" />
        </svg>
    );
}
