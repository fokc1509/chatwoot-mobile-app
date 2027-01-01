const { transformIgnorePatterns } = require('jest-expo/jest-preset');

module.exports = {
  preset: 'jest-expo',
  moduleDirectories: ['node_modules', 'src'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  // The preset's list of packages to transform, plus FlashList, which ships as ES modules. It only
  // matters to a suite that loads the real list.
  transformIgnorePatterns: transformIgnorePatterns.map(pattern =>
    pattern.replace('/node_modules/(?!(', '/node_modules/(?!(@shopify/flash-list|'),
  ),
};
