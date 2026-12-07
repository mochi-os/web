// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.

// The Prettier configuration of every app's web package, which each names in
// its package.json ("prettier": "@mochi/web/configuration/prettier") in place
// of a copy of its own: the 24 copies had drifted. The plugins are the app's
// own devDependencies, resolved from the app.
export default {
  arrowParens: 'always',
  semi: false,
  tabWidth: 2,
  printWidth: 80,
  singleQuote: true,
  jsxSingleQuote: true,
  trailingComma: 'es5',
  bracketSpacing: true,
  endOfLine: 'lf',
  plugins: [
    '@trivago/prettier-plugin-sort-imports',
    'prettier-plugin-tailwindcss',
  ],
  importOrder: [
    '^path$',
    '^vite$',
    '^@vitejs/(.*)$',
    '^react$',
    '^react-dom/client$',
    '^react/(.*)$',
    '^globals$',
    '^zod$',
    '^date-fns$',
    '^react-hook-form$',
    '^use-intl$',
    '^@radix-ui/(.*)$',
    '^@hookform/resolvers/zod$',
    '^@tanstack/react-query$',
    '^@tanstack/react-router$',
    '<THIRD_PARTY_MODULES>',
    '^@/assets/(.*)',
    '^@/api/(.*)$',
    '^@/stores/(.*)$',
    '^@/lib/(.*)$',
    '^@/utils/(.*)$',
    '^@/constants/(.*)$',
    '^@/context/(.*)$',
    '^@/hooks/(.*)$',
    '^@/components/layouts/(.*)$',
    '^@/components/ui/(.*)$',
    '^@/components/errors/(.*)$',
    '^@/components/(.*)$',
    '^@/features/(.*)$',
    '^[./]',
  ],
}
