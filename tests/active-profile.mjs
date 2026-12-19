// Chromium only consults this estimate when assigning a new same-site page.
// It does not cap growth of an existing renderer or change V8 heap limits.
export const reuse='ProcessPerSiteUpToMainFrameThreshold:ProcessPerSiteMainFrameThreshold/6/ProcessPerSiteMainFrameTotalMemoryLimit/402653184';
const background='MemoryPurgeInBackground:memory_purge_background_min_delay/12s/memory_purge_background_max_delay/18s';
export const initialOptions={disabled:['ProcessPerSiteForDSE'],features:background};
export const activeOptions={disabled:['ProcessPerSiteForDSE'],features:reuse+','+background};
