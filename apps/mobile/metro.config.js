// Expo's defaults already understand this pnpm workspace (shared packages under packages/).
const { getDefaultConfig } = require('expo/metro-config');

module.exports = getDefaultConfig(__dirname);
