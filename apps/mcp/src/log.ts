/**
 * The only voice of the server: stderr, since stdout carries the MCP messages. A line is a constant and its fields a closed
 * list of non-personal facts (a status code, a duration): never the token, a URL with a key, a query nor any data read.
 */
type Fields = { status?: number; ms?: number; tool?: string; reason?: string; hint?: string };

const write = (level: string, message: string, fields: Fields = {}) => {
  process.stderr.write(`${JSON.stringify({ level, message, ...fields })}\n`);
};

export const logger = {
  info: (message: string, fields?: Fields) => write('info', message, fields),
  warn: (message: string, fields?: Fields) => write('warn', message, fields),
  error: (message: string, fields?: Fields) => write('error', message, fields),
};
