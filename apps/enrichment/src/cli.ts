import { runCli } from './cli/run';
import { ConfigError, readConfig } from './config/config';

try {
  process.exitCode = runCli(process.argv.slice(2), readConfig(), { out: (line) => console.log(line), err: (line) => console.error(line) });
} catch (error) {
  console.error(error instanceof ConfigError ? `Configuration invalide : ${error.variables.join(', ')}` : 'Erreur inattendue.');
  process.exitCode = 1;
}
