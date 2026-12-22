const paths = {
    search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
    ticket: 'M3 5h18v4a3 3 0 0 0 0 6v4H3v-4a3 3 0 0 0 0-6V5Zm12 0v2m0 4v2m0 4v2',
    flag: 'M5 21V4c5-5 9 5 15 0v10c-6 5-10-5-15 0',
    bank: 'm2 8 10-5 10 5v1H2zM5 12v6m4.7-6v6m4.6-6v6m4.7-6v6M2 21h20',
    bell: 'M18 9a6 6 0 1 0-12 0c0 5-2 6-2 8h16c0-2-2-3-2-8ZM10 20a2.5 2.5 0 0 0 4 0',
    bookmark: 'M5 3h14v18l-7-4-7 4z',
    support: 'M3 14v-3a9 9 0 0 1 18 0v6a4 4 0 0 1-4 4h-5M3 11h4v6H5a2 2 0 0 1-2-2Zm18 0h-4v6h4',
    back: 'M20 12H4m7-7-7 7 7 7',
    message: 'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2ZM7 9h10M7 13h6',
    pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    person: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 7 0 0 1 16 0',
    menu: 'M8 5h8m-8 0V3h8v4H8V5H5v16h14V5h-3M9 12h6m-6 4h4',
    money: 'M3 5h18v14H3zM3 10h18M7 15h3',
    history: 'M3 12a9 9 0 1 0 2.6-6.4L3 8m0-5v5h5m4-1v5l3 2',
    shield: 'M12 2 4 5v6c0 5 3 9 8 11 5-2 8-6 8-11V5zM8.5 12l2.5 2.5 5-5',
    arrow: 'm9 6 6 6-6 6',
    map: 'M14 4h6v6m0-6L10 14m0-9H4v15h15v-6',
    check: 'm5 12 4 4L19 6',
    cancel: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM6 6l12 12',
    clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
    refresh: 'M21 4v6h-6M3 20v-6h6M4 9a8.5 8.5 0 0 1 14-3l3 4M20 15a8.5 8.5 0 0 1-14 3l-3-4',
    filter: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM17 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
    calendar: 'M4 5h16v16H4zM8 3v5m8-5v5M4 11h16M8 15h2m4 0h2',
    settings: 'M9.5 4 10 1.8h4L14.5 4l2.1 1.2 2.2-.6 2 3.5-1.6 1.7v4.4l1.6 1.7-2 3.5-2.2-.6-2.1 1.2-.5 2.2h-4L9.5 20l-2.1-1.2-2.2.6-2-3.5 1.6-1.7V9.8L3.2 8.1l2-3.5 2.2.6L9.5 4ZM15.3 12a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 1 1 6.6 0',
    go: 'M3 10 21 3l-7 18-3-8z',
};

export function BookingIcon({ name, className = 'size-5' }: { name: keyof typeof paths; className?: string }) {
    return (
        <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`shrink-0 ${className}`}
        >
            <path d={paths[name]} />
        </svg>
    );
}
