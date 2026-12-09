import { asc, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { companies } from '../db/schema';
import { badRequest, conflict, notFound } from '../lib/errors';
import { getAdapter, parseCareersUrl } from '../sources';
import type { HttpClient } from '../sources/types';

export const listCompanies = (db: Db) => db.select().from(companies).orderBy(asc(companies.name));

// "acme-labs" -> "Acme Labs". The name can be edited later; the board token is what matters.
export function nameFromToken(token: string): string {
  return token
    .split(/[-_.]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

// Adds a company board after checking that the board answers (SPEC: "checks the board responds before saving").
export async function addCompany(db: Db, http: HttpClient, careersUrl: string) {
  const { platform, boardToken } = parseCareersUrl(careersUrl);
  const adapter = getAdapter(platform);
  const [request] = adapter.plan({
    queries: [],
    locations: [],
    companies: [{ name: nameFromToken(boardToken), platform, boardToken, active: true }],
    keys: {},
  });
  if (!request) throw badRequest('Could not build the board request', 'INVALID_CAREERS_URL');
  try {
    await http.requestJson(request.method, request.url, request.body);
  } catch {
    throw badRequest(
      `The ${platform} board "${boardToken}" did not respond. Check the careers URL.`,
      'BOARD_NOT_FOUND',
    );
  }

  const [existing] = await db
    .select({ id: companies.id })
    .from(companies)
    .where(eq(companies.boardToken, boardToken));
  if (existing) throw conflict(`${boardToken} is already in your company list`);

  const [row] = await db
    .insert(companies)
    .values({ name: nameFromToken(boardToken), platform, boardToken, active: true })
    .returning();
  if (!row) throw badRequest('Could not save the company', 'SAVE_FAILED');
  return row;
}

export async function deleteCompany(db: Db, id: string): Promise<void> {
  const [row] = await db
    .delete(companies)
    .where(eq(companies.id, id))
    .returning({ id: companies.id });
  if (!row) throw notFound(`Company ${id} not found`);
}
