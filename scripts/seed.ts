import { config } from 'dotenv';
config({ path: '.env.local', quiet: true });
config({ quiet: true });

import { createDb } from '../lib/db/client';
import { seedDatabase } from '../lib/db/seed';

const db = createDb();
seedDatabase(db)
  .then((res) => {
    console.log(
      `Seeded ${res.restaurants} restaurants and ${res.dishes} dishes. Sanitised descriptions: ${res.flaggedDescriptions.join(', ')}`,
    );
    process.exit(0);
  })
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
