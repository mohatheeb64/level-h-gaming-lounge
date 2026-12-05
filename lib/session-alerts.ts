export type SessionCompletion = { id: string; console_id: number; ended_at: string };

// A first successful poll establishes a baseline; don't ring for historical sessions.
// Keep the seen IDs for the life of the enabled dashboard, including when a poll fails.
export function observeCompletions(previous: Set<string> | null, rows: SessionCompletion[]) {
    const seen = new Set(previous ?? []);
    const fresh: SessionCompletion[] = [];
    for (const row of rows) {
        if (previous !== null && !seen.has(row.id)) fresh.push(row);
        seen.add(row.id);
    }
    fresh.sort((a,b) => Date.parse(a.ended_at)-Date.parse(b.ended_at) || a.console_id-b.console_id);
    return { seen, fresh };
}
