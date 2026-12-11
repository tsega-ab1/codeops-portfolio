import { mkdir, readdir, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { Injectable } from "@nestjs/common";
import { uploadRoot } from "../../config/storage.config.js";
import type { ListableStorage, StoredObject } from "./storage.service.js";

// Local disk: simplest possible, and a TRAP in a container (every upload is gone at the next restart). It sits behind the
// StorageService interface so Module 7 can replace it with object storage by changing one line in StorageModule.
@Injectable()
export class LocalStorageService implements ListableStorage {
  readonly root = uploadRoot();

  async put(key: string, body: Buffer, _contentType: string): Promise<void> {
    const full = this.resolveInside(key);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, body);
  }

  async delete(key: string): Promise<void> {
    try {
      await unlink(this.resolveInside(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; // already gone is fine
    }
  }

  urlFor(key: string): string {
    this.resolveInside(key); // refuse to build a URL for a key that could not be stored
    return `/static/${key}`;
  }

  // Day 68: every file under a prefix, with its age. Keys come back with forward slashes, exactly as put() received them.
  // Symlinks are skipped (isFile() is false for them): the sweep never follows one out of the upload directory.
  async list(prefix: string): Promise<StoredObject[]> {
    const base = this.resolveInside(prefix.replace(/\/+$/, ""));
    const found: StoredObject[] = [];
    const walk = async (dir: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return; // nothing stored under this prefix yet
        throw error;
      }
      for (const entry of entries) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) await walk(full);
        else if (entry.isFile()) found.push({ key: relative(this.root, full).split(sep).join("/"), modifiedAt: (await stat(full)).mtime });
      }
    };
    await walk(base);
    return found;
  }

  // Check the RESOLVED path, not the input: even with a generated name, assert that the file lands inside the root.
  // Path traversal is the one bug on Day 64's list that turns an image upload into a compromised server.
  private resolveInside(key: string): string {
    const full = resolve(this.root, key);
    const rel = relative(this.root, full);
    if (key === "" || rel === "" || rel.startsWith("..") || isAbsolute(rel)) {
      throw new Error(`Refusing a storage key that escapes the upload directory: ${JSON.stringify(key)}`);
    }
    return full;
  }
}
