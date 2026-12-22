import { formatJstDateTime } from './datetime';
import type { CampaignOfferRecord } from './types';

export function offerTime(value: string | null) {
    return formatJstDateTime(value, {
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

export function offerExpiry(offer: CampaignOfferRecord) {
    const expiry = offerTime(offer.offer_expires_at);
    return expiry ? expiry + 'まで' : '有効期限なし';
}

function deadline(offer: CampaignOfferRecord) {
    return offer.offer_expires_at ? Date.parse(offer.offer_expires_at) : Infinity;
}

export function groupOffers(offers: CampaignOfferRecord[]) {
    const available = offers.filter((offer) => offer.status === 'available').sort((a, b) => deadline(a) - deadline(b));
    const reserved = offers.filter((offer) => offer.status === 'reserved');
    const history = offers.filter((offer) => offer.status === 'consumed' || offer.status === 'expired');
    return { available, reserved, history };
}
