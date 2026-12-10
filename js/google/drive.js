// Google Drive API v3 – die Vorstands-App liest Drive nur (V4/V5); geschrieben wird hier nichts.
import { api, enc } from './client.js';

const BASE = 'https://www.googleapis.com/drive/v3';
const ALL = { supportsAllDrives: true };

export const getFile = (id, fields = 'id,name,mimeType,modifiedTime,webViewLink') =>
  api(`${BASE}/files/${enc(id)}`, { query: { fields, ...ALL } });

export const downloadText = (id) => api(`${BASE}/files/${enc(id)}`, { query: { alt: 'media', ...ALL }, as: 'text' });
