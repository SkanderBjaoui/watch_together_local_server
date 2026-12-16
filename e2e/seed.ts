// Creates the two test accounts in a throwaway database. Refuses to touch the real one.
import { createDb } from '../backend/src/db';
import { createUser } from '../backend/src/services/auth';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('Set DATABASE_URL to a throwaway database first');
const db = createDb(url);
await createUser(db, { username: 'owner', displayName: 'Owner', password: 'password123', role: 'admin' });
await createUser(db, { username: 'friend', displayName: 'Friend', password: 'password123', role: 'member' });
await db.$disconnect();
