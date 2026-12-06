import type { PublicMaintenancePeriod } from '../../../../shared/maintenance';

export interface ScheduledMaintenanceGroup {
  title: string;
  /** Shared trimmed description when every period in the group has the same description; null when descriptions differ. / 组内所有时段描述一致时为共用描述，否则为 null。 */
  sharedDescription: string | null;
  periods: PublicMaintenancePeriod[];
}

function comparePeriods(a: PublicMaintenancePeriod, b: PublicMaintenancePeriod): number {
  const startDiff = Date.parse(a.startsAt) - Date.parse(b.startsAt);
  if (Number.isFinite(startDiff) && startDiff !== 0) return startDiff;
  const endDiff = Date.parse(a.endsAt) - Date.parse(b.endsAt);
  if (Number.isFinite(endDiff) && endDiff !== 0) return endDiff;
  return a.startsAt.localeCompare(b.startsAt);
}

/**
 * Group scheduled maintenance periods by identical title while preserving first-seen group order
 * and sorting periods chronologically within each group.
 * 按相同标题合并计划维护条目，保留首次出现顺序，并将每组内的时段按开始时间升序排列。
 */
export function groupScheduledMaintenance(
  items: readonly PublicMaintenancePeriod[],
): ScheduledMaintenanceGroup[] {
  const byTitle = new Map<string, PublicMaintenancePeriod[]>();
  for (const item of items) {
    const title = item.title.trim();
    const bucket = byTitle.get(title);
    if (bucket) bucket.push(item);
    else byTitle.set(title, [item]);
  }

  const groups: ScheduledMaintenanceGroup[] = [];
  for (const [title, rawPeriods] of byTitle) {
    const periods = [...rawPeriods].sort(comparePeriods);
    const firstDesc = periods[0]?.description.trim() ?? '';
    const allSameDesc = periods.every((p) => p.description.trim() === firstDesc);
    groups.push({
      title,
      sharedDescription: allSameDesc ? firstDesc : null,
      periods,
    });
  }
  return groups;
}
