import {realOptions} from './real-profile.mjs';
// Use Chromium's default foreground thread cache and delay compression until
// the renderer is in the background, outside the loading phase.
export const passive={
  ...realOptions,disabled:['ProcessPerSiteForDSE','Prewarm']
};
export const balanced={features:passive.features,disabled:[...passive.disabled,'PreemptiveSodaDownload'],relaxed:true};
// Retain the memory profile and compress eligible strings using a faster
// Zstd preset. The speech packs remain installable on demand.
export const compact={
  ...realOptions,disabled:[...realOptions.disabled,'PreemptiveSodaDownload'],
  features:realOptions.features+',UseZstdForParkableStrings:compression_level/-1'
};
