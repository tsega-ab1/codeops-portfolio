// Three methods are the WHOLE interface: put it somewhere, remove it, tell me its URL.
// Everything else an S3 client offers is detail the services must never see: that is what keeps the Module 7 swap to one line.
export const STORAGE = Symbol("STORAGE");

export interface StorageService {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
  urlFor(key: string): string;
}

// Day 68: the orphan sweep must SEE what is stored. Listing is a separate, optional capability so a storage (or a test double) that
// cannot list still satisfies StorageService, and the sweep says so instead of crashing. S3 can list (ListObjectsV2) in Module 7.
export interface StoredObject {
  key: string;
  modifiedAt: Date;
}
export interface ListableStorage extends StorageService {
  list(prefix: string): Promise<StoredObject[]>;
}
export function isListable(storage: StorageService): storage is ListableStorage {
  return typeof (storage as Partial<ListableStorage>).list === "function";
}
