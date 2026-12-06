/**
 * Computes the 3-state Obsidian export status for a conversation or document:
 * - green ('synced'): export_to_obsidian is enabled (1)
 * - orange ('paused'): export_to_obsidian is disabled (0), but item was previously synced (obsidian_checksum set)
 * - red ('unsynced'): export_to_obsidian is disabled (0) and never synced
 */
export function getObsidianExportStatus(item) {
  const enabled = Boolean(item?.export_to_obsidian);
  const hasSyncedBefore = Boolean(item?.obsidian_checksum);

  if (enabled) {
    return {
      state: 'synced',
      color: 'green',
      label: hasSyncedBefore ? 'Synced' : 'Export On',
      title: hasSyncedBefore
        ? 'Obsidian export enabled and synced'
        : 'Obsidian export enabled'
    };
  }

  if (hasSyncedBefore) {
    return {
      state: 'paused',
      color: 'orange',
      label: 'Paused',
      title: 'Obsidian export paused (existing .md file kept on disk; future updates will not sync)'
    };
  }

  return {
    state: 'unsynced',
    color: 'red',
    label: 'Not Synced',
    title: 'Obsidian export disabled (not synced to Obsidian)'
  };
}
