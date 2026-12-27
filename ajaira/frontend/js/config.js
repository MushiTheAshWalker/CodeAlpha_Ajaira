// Deployment settings. API calls are same-origin (Netlify proxies /api to Render).
// WebSockets cannot pass through that proxy, so set SOCKET_URL to the Render URL in production.
export const SOCKET_URL = '';
export const CONTACT_EMAIL = ''; // shown on the contact section when set
export const SOCIAL_LINKS = []; // e.g. [{ label: 'GitHub', url: 'https://github.com/you/ajaira' }] - real accounts only
