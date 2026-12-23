// Matches the is_over_18 consent required by the registration API.
export const registrationAge = 18;

export const modes = [
    { role: 'user', description: '予約する', image: '/images/register/uke-card.webp' },
    { role: 'therapist', description: '予約を受ける', image: '/images/register/tachi-card.webp' },
] as const;
