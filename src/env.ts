import {defineEnvVars} from '@sveltejs/kit/env';

// Both variables are private and `static`: their build-time values are inlined into the
// server bundle, so the deployed container does not need them in its environment.
export const variables = defineEnvVars({
  NETWORK: {
    static: true,
    description: 'Network the dashboard reports on: "mainnet" or "testnet" (empty falls back to testnet).',
  },
  LAUNCH_DATE: {
    static: true,
    description: 'Mainnet launch date (ISO 8601). Pre-launch data is zeroed for launch-anchored metrics.',
  },
});
