const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Prevent aggressive minification that strips keyboard handlers
config.transformer.minifierConfig = {
  keep_fnames: true,
  mangle: {
    keep_fnames: true,
  },
  compress: {
    drop_console: false,
    keep_fnames: true,
  },
};

// Ensure keyboard event handlers are preserved
config.resolver.platforms = ['ios', 'android', 'native', 'web'];

// framer-motion (used by moti) crashes on web with tslib's default entry file:
// "Cannot destructure property '__extends' of 'tslib.default'". Use its plain ES module there.
const TSLIB = require.resolve('tslib/tslib.es6.js');
const resolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === 'web' && moduleName === 'tslib') return { type: 'sourceFile', filePath: TSLIB };
  return (resolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
