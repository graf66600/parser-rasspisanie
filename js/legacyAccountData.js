const keys = ['pwa_journal', 'pwa_sync_queue', 'pwa_custom_students', 'pwa_student_subgroups',
  'pwa_journal_tombstones', 'pwa_journal_recovery_v1', 'pwa_journal_conflicts', 'pwa_journal_cloud_baseline'];

export const hasLegacyAccountData = () => keys.some(key => localStorage.getItem(key) !== null);
export function downloadLegacyAccountData() {
  const archive = {
    format: 'college-journal-backup', version: 1, exportedAt: new Date().toISOString(),
    values: Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)])),
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(archive, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'journal-before-accounts.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
