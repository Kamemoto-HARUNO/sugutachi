export const reactionLabels = {
    '👍': 'いいね',
    '❤️': 'ハート',
    '😂': '笑った',
    '😮': 'びっくり',
    '😢': '悲しい',
    '🙏': 'ありがとう',
};

export type Reaction = keyof typeof reactionLabels;
export type Reactions = {
    user: Reaction | null;
    therapist: Reaction | null;
    version: number;
};
