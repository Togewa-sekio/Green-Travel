import { mkdirSync } from 'node:fs';

// Native reporters need their destination directory to exist before testing.
mkdirSync(new URL('../test-results/', import.meta.url), { recursive: true });
