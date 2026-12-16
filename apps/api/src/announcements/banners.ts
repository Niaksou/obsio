import type { AppBanner, ConsoleBanner } from '@obsio/shared';
import { and, desc, gt, isNull, lte, or, sql } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import { announcementBanner } from '../db/schema/index.js';

// Bandeau de l'éditeur dans l'application : à tous les clients ou à certains, pendant une
// période ; retiré plutôt que supprimé. Table globale de l'éditeur (hors RLS), filtrée ici sur
// l'organisation du membre qui la lit.

type Row = typeof announcementBanner.$inferSelect;

const toConsoleBanner = (row: Row): ConsoleBanner => ({
  id: row.id,
  createdAt: row.createdAt.toISOString(),
  authorName: row.authorName,
  message: row.message,
  level: row.level,
  startsAt: row.startsAt.toISOString(),
  endsAt: row.endsAt.toISOString(),
  allClients: row.clientOrganisationIds === null,
  organisations: row.clientOrganisationIds?.length ?? 0,
  withdrawnAt: row.withdrawnAt?.toISOString() ?? null,
});

export async function listBanners(db: Database): Promise<ConsoleBanner[]> {
  const rows = await db
    .select()
    .from(announcementBanner)
    .orderBy(desc(announcementBanner.startsAt));
  return rows.map(toConsoleBanner);
}

export { toConsoleBanner };

/** Bandeaux en cours pour un membre de cette organisation. */
export async function activeBanners(
  db: Database,
  organisationId: string,
  now = new Date(),
): Promise<AppBanner[]> {
  const rows = await db
    .select({
      id: announcementBanner.id,
      message: announcementBanner.message,
      level: announcementBanner.level,
    })
    .from(announcementBanner)
    .where(
      and(
        isNull(announcementBanner.withdrawnAt),
        lte(announcementBanner.startsAt, now),
        gt(announcementBanner.endsAt, now),
        or(
          isNull(announcementBanner.clientOrganisationIds),
          sql`${organisationId}::uuid = any(${announcementBanner.clientOrganisationIds})`,
        ),
      ),
    )
    .orderBy(announcementBanner.startsAt);
  return rows;
}
