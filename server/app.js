// Compatibility composition entry: does not open a database or start a server.
import { createServices } from './composition.js';
import { createHttpApp } from './http/app.js';
export function createApp(db, options = {}) {
  return createHttpApp(createServices(db), options);
}
