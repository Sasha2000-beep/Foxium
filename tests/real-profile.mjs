import {activeOptions} from './active-profile.mjs';

// Bound only Blink's retention of reusable resources. None of these settings
// caps page allocations, V8 heap sizes, or the number of renderer processes.
const release='ReleaseResourceDecodedDataOnMemoryPressure';
const cache='MemoryCacheStrongReference:memory_cache_strong_ref_total_size_threshold/16777216/memory_cache_strong_ref_resource_size_threshold/3145728';
export const trim={disabled:[...activeOptions.disabled,'PartitionAllocLargeThreadCacheSize','Prewarm'],
  features:[activeOptions.features,release,cache].join(',')};
export const realOptions={
  earlyReclaim:true,decommit:true,
  disabled:[...trim.disabled,'LessAggressiveParkableString'],
  features:trim.features+',CompressParkableStrings:max_disk_capacity_mb/8'
};
