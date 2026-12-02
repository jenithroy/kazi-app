export const redditKeys = {
  all: ['reddit-leads'] as const,
  leads: () => [...redditKeys.all, 'leads'] as const,
  emails: () => [...redditKeys.all, 'emails'] as const,
  settings: () => [...redditKeys.all, 'settings'] as const,
};
