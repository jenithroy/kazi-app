export const requestKeys = {
  all: ['outreach-requests'] as const,
  /** One request, by its id: the sheet's own read, kept up to date by every action from the row the database answers with. */
  one: (id: string) => [...requestKeys.all, 'one', id] as const,
};
