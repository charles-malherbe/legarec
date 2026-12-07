// Tests at a simulated instant (scripts/heures-simulees.sh): Chromium, which writes the PDF, crashes under libfaketime.
// It alone is started without it, and keeps the true clock, as Valkey does; Node and PostgreSQL read the false one.
const childProcess = require('node:child_process');

const spawn = childProcess.spawn;
childProcess.spawn = function (command, args, options) {
  if (Array.isArray(args) && /chrom|headless_shell/iu.test(String(command))) {
    const env = { ...(options?.env ?? process.env) };
    delete env.LD_PRELOAD;
    return spawn.call(this, command, args, { ...options, env });
  }
  return spawn.apply(this, arguments);
};
require('node:module').syncBuiltinESMExports();
