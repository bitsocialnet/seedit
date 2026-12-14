// A returning account may use its own RPC or gateway settings. Only speculate on the
// default transport and wallet proof when the origin has no existing databases.
export const getNewAccountModules = async (): Promise<string[]> => {
  const modules = document.head.querySelectorAll<HTMLMetaElement>('meta[name="seedit-account-module"]');
  if (!modules.length) return [];
  try {
    if ((await indexedDB.databases()).length) return [];
  } catch {
    // Storage may be restricted or database enumeration unsupported. Normal imports still work.
    return [];
  }
  return Array.from(modules, (module) => new URL(module.content, document.baseURI).href);
};
