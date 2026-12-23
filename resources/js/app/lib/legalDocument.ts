export type LegalDocumentType = 'terms' | 'privacy' | 'commerce';

type Section = {
    id: string;
    heading: string;
    label: string;
    body: string;
};

// Recognize only heading shapes used by the public documents. Keep the source
// text, including any preamble and unfamiliar formats, in its original order.
function headingFor(type: LegalDocumentType, line: string, afterBreak: boolean) {
    if (type === 'terms') {
        const article = /^第[0-9０-９]+条[（(](.+)[）)]\s*$/u.exec(line);
        if (article || line.trim() === '附則') return { heading: line, label: article?.[1] ?? line };
    }
    if (type === 'privacy' && afterBreak) {
        // Numbered lists inside the section use the same prefix.
        const chapter = /^[0-9０-９]+[.．]\s+(.+)$/u.exec(line);
        if (chapter) return { heading: line, label: chapter[1] };
    }
    if (type === 'commerce') {
        const field = /^([一-龠ぁ-んァ-ヶー・a-zA-Z]{1,40})[:：]/u.exec(line);
        if (field && !line.startsWith('//', field[0].length)) return { heading: field[0], label: field[1] };
    }
    return null;
}

export function legalSections(type: LegalDocumentType, body: string): Section[] {
    const sections: Section[] = [];
    let current: Section = { id: 'intro', heading: '', label: '', body: '' };
    let afterBreak = true;
    let number = 0;
    // Keep line endings with their source line so joining the sections is lossless.
    for (const raw of body.match(/[^\r\n]*(?:\r\n?|\n|$)/g) ?? []) {
        const line = raw.replace(/[\r\n]+$/, '');
        const match = headingFor(type, line, afterBreak);
        if (match) {
            if (current.heading || current.body) sections.push(current);
            current = { id: 'section-' + ++number, ...match, body: raw.slice(match.heading.length) };
        } else {
            current.body += raw;
        }
        afterBreak = !line.trim();
    }
    sections.push(current);
    return sections;
}
