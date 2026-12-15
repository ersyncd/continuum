import { documentData } from '#lib/documents.server.js';

export const load = () => ({ document: documentData('index') });
