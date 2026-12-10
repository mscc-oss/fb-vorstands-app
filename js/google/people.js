// Eigenes Google-Profil (aus dem Anmelde-Token). Das Verzeichnis liest js/backend/backend.js.
import { api } from './client.js';

export const userinfo = () => api('https://openidconnect.googleapis.com/v1/userinfo');
