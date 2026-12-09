import type { IconName } from './Icon';

export const NAV: { key: string; label: string; icon: IconName }[] = [
  { key: '', label: 'Overview', icon: 'dashboard' },
  { key: 'jobs', label: 'Jobs', icon: 'briefcase' },
  { key: 'pipeline', label: 'Pipeline', icon: 'kanban' },
  { key: 'insights', label: 'Insights', icon: 'chart' },
  { key: 'knowledge', label: 'Knowledge base', icon: 'book' },
  { key: 'settings', label: 'Settings', icon: 'settings' },
];
