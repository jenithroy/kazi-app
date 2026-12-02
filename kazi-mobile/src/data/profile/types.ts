/** A person as the name index sees them: enough to link a name to a profile. */
export interface PersonName {
  id: string;
  name: string;
}

/**
 * Everything a profile sheet shows. `phone` and `address` are null for anyone the database does not let you read them
 * for: the `fs_employees` view masks them unless you are that person or HR.
 */
export interface PersonProfile {
  id: string;
  name: string;
  email: string | null;
  role: string;
  location: string | null;
  status: string | null;
  joinDate: string | null;
  phone: string | null;
  address: string | null;
  avatarUrl: string | null;
}

/** One tracked thing the person did, from the `activity_feed` view. */
export interface PersonEvent {
  id: string;
  at: string;
  action: string;
  target: string | null;
  section: string | null;
  path: string | null;
}
