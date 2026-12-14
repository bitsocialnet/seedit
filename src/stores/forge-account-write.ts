// Check the current Forge session and save its changes in the same operation. Otherwise a late profile
// response can restore a credential after logout, or logout can discard a profile that just finished.
let pending = Promise.resolve();

export const queueAccountWrite = <T>(write: () => Promise<T>): Promise<T> => {
  const result = pending.then(write);
  pending = result.then(
    () => {},
    () => {},
  );
  return result;
};
