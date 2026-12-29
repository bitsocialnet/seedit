// Both releases need these names to invalidate or erase an existing device.
// Keep them separate from the optional inbox and its delivery logic.
export const dmMarker = ({ id }: { id: string }) => 'seedit.dm.v1/' + id;
export const dmGenerationKey = ({ id }: { id: string }) => 'seedit.dm.session/' + id;
export const dmErasurePrefix = 'seedit.dm.erase/';
export const dmStorageKeys = (id: string) => ({ marker: dmMarker({ id }), generation: dmGenerationKey({ id }) });
