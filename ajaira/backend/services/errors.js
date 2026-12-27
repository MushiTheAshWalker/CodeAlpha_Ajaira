class AppError extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code; } }
const fail = (status, message, code) => { throw new AppError(status, message, code); };
// A safe non-negative whole number for offsets taken from the query string.
const whole = v => { const n = Math.floor(Number(v)); return n > 0 && n <= 1e9 ? n : 0; };
module.exports = { AppError, fail, whole };
