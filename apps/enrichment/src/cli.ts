import { runCli } from './cli/run';
import { runServer } from './cli/server';
import { runWork } from './cli/work';
import { ConfigError, readConfig } from './config/config';

const io = { out: (line: string) => console.log(line), err: (line: string) => console.error(line) };
const argv = process.argv.slice(2);
try {
  process.exitCode = (await runWork(argv, io, { env: process.env })) ?? (await runServer(argv, io, process.env)) ?? runCli(argv, readConfig(), io);
} catch (error) {
  console.error(error instanceof ConfigError ? `Configuration invalide : ${error.variables.join(', ')}` : 'Erreur inattendue.');
  process.exitCode = 1;
}
