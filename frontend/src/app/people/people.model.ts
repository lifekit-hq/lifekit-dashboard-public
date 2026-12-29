/** A right in the service's catalog (`GET /v1/rights`): a product a person can be let into. */
export interface Right {
  id: string;
  name: string;
}

export interface Person {
  /** Null for an account with no primary email; it cannot be resent. */
  email: string | null;
  name: string | null;
  /** Catalog right ids held. */
  rights: string[];
  suspended: boolean;
  /** The service's one-line tailnet membership and groups summary; null when not configured. */
  tailnet: string | null;
  /** Per-person problems, plain sentences. */
  drift: string[];
}

export interface PeopleList {
  people: Person[];
  tailnetConfigured: boolean;
  tailnetNotes: string[];
  /** Tailnet-wide problems. */
  drift: string[];
}

export interface InviteRequest {
  email: string;
  rights: string[];
  send?: boolean;
  inviteUrl?: string;
}

export interface ResendRequest {
  email: string;
  rights: string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;

/** The catalog, keeping only well-formed entries; the service is trusted but not blindly. */
export function parseRights(body: unknown): Right[] {
  const list = isRecord(body) && Array.isArray(body['rights']) ? body['rights'] : [];
  return list.flatMap((entry): Right[] => {
    if (!isRecord(entry)) {
      return [];
    }
    const id = text(entry['id']);
    return id ? [{id, name: text(entry['name']) ?? id}] : [];
  });
}

export function parsePeople(body: unknown): PeopleList {
  const root = isRecord(body) ? body : {};
  const people = Array.isArray(root['people']) ? root['people'] : [];
  return {
    people: people.flatMap((entry): Person[] =>
      isRecord(entry)
        ? [
            {
              email: text(entry['email']),
              name: text(entry['name']),
              rights: strings(entry['rights']),
              suspended: entry['suspended'] === true,
              tailnet: text(entry['tailnet']),
              drift: strings(entry['drift']),
            },
          ]
        : []
    ),
    tailnetConfigured: root['tailnet_configured'] === true,
    tailnetNotes: strings(root['tailnet_notes']),
    drift: strings(root['drift']),
  };
}

/** The runbook section that turns the service on; the page points the owner there. */
export const PEOPLE_RUNBOOK = 'lifekit-stack docs/runbook.md, "People serve"';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const looksLikeEmail = (value: string): boolean => EMAIL.test(value.trim());

/** Empty is fine (the field is optional); otherwise an https link, as the service requires. */
export const validInviteLink = (value: string): boolean => {
  const link = value.trim();
  if (link === '') {
    return true;
  }
  try {
    return new URL(link).protocol === 'https:';
  } catch {
    return false;
  }
};
