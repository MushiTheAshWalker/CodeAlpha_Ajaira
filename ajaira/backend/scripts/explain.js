// Turns common startup failures into instructions.
module.exports = e => {
  const help = {
    ECONNREFUSED: 'MySQL is not running. On Windows press Win+R, type services.msc and start MySQL80.',
    ER_ACCESS_DENIED_ERROR: 'MySQL rejected the user name or password. Run: npm run setup',
    ER_BAD_DB_ERROR: 'The database does not exist yet. Run: npm run setup'
  }[e.code];
  return '\nAJAIRA could not use the database: ' + (help || `${e.code || ''} ${e.message}`) + '\n';
};
