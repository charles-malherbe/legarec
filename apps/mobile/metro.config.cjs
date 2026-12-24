const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const root = path.dirname(require.resolve('./package.json'));
const config = getDefaultConfig(root);
const demo = process.env.EXPO_PUBLIC_DEMO === '1';
const file = (name) => ({ type: 'sourceFile', filePath: path.join(root, 'src/demo', name) });

/**
 * The simulated server of the web portal (apps/espace/src/mocks) goes into the demonstration alone: in the real application,
 * `#demo` is an empty module. What it borrows from the browser, or does not need on a phone, is replaced.
 */
const REPLACED = { msw: 'msw.ts', '@legarec/platform': 'platform.ts', '@legarec/documents': 'documents.ts', './routes/transactionalEmails': 'emails.ts' };

config.resolver.resolveRequest = (context, name, platform) => {
  if (name === '#demo') return file(demo ? 'server.ts' : 'off.ts');
  if (context.originModulePath.includes(`${path.sep}mocks${path.sep}`) && REPLACED[name]) return file(REPLACED[name]);
  return context.resolveRequest(context, name, platform);
};

module.exports = config;
