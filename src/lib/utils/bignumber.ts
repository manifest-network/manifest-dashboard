import {BigNumber} from "bignumber.js";

// bignumber.js 11 throws on invalid input by default (`STRICT: true`). The dashboard relies
// on the earlier behaviour, where invalid input (e.g. an "N/A" placeholder) yields NaN and
// callers check `isNaN()`. Import BigNumber from this module, never from "bignumber.js"
// directly, so the setting is applied before first use on both server and client.
BigNumber.config({STRICT: false});

export {BigNumber};
